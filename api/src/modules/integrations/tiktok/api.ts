import { z } from 'zod';
import type { TiktokEnv } from '../../../lib/env.ts';
import {
  DEFAULT_TIMEOUT_MS,
  type Fetcher,
  fetcher,
  getCircuitBreaker,
  type HttpFailure,
  jsonFetch,
  MAX_RESPONSE_BYTES,
  readBoundedText,
} from '../_shared/http.ts';

// F9a · TikTok Business API (v1.3) over `fetch`. Same rules as the Graph and Google clients: a bounded timeout, Zod down
// to the fields we use, and an error that carries no URL, token, secret, header or body: only a kind and TikTok's own
// numeric code. See docs/specs/F9a-technical-plan.md §4 and §9.
//
// A ⚑ is a value TikTok's own pages do not settle, so only a real app or a real lead can. Everything else in this
// file was checked on 2026-12-10 (docs/specs/F16e-tiktok-go-live.md). No call has been made to a real TikTok app.
// Fixtures stay `"_shape": "docs, not recorded"` until a real payload replaces them.

// ---- paths, codes, field names ---------------------------------------------------------------------------------------

/** Where the person signs in (a browser URL, not an API call). */
export const AUTH_PORTAL = 'https://business-api.tiktok.com/portal/auth';

export const API_BASE = 'https://business-api.tiktok.com/open_api/v1.3/';

/**
 * Paths under API_BASE. v1.3 uses `page/lead/...`, not `pages/leads/...` (Create a lead download task,
 * Download leads). `lead/get/` is the synchronous read (API reference: Leads Retrieval). ⚑5 Its response
 * wrapper is not on a page this check could open, so the schema below stays the fixture shape.
 */
export const PATHS = {
  token: 'oauth2/access_token/',
  advertisers: 'oauth2/advertiser/get/',
  forms: 'page/get/',
  fields: 'page/field/get/',
  subscribe: 'subscription/subscribe/',
  subscriptions: 'subscription/get/',
  unsubscribe: 'subscription/unsubscribe/',
  revoke: 'oauth2/revoke_token/',
  leadTask: 'page/lead/task/',
  leadTaskDownload: 'page/lead/task/download/',
  leadGet: 'lead/get/',
} as const;

/** Instant forms. `page/get/` takes `business_type` `LEAD_GEN` (Get a test lead; Export leads). */
export const LEAD_FORM_BUSINESS_TYPE = 'LEAD_GEN';

/**
 * TikTok answers most errors with HTTP 200 and a non-zero `code`. The sets are the return-code appendix.
 * A token TikTok will not accept is `auth` (Reconnect, never a refresh call). 40001 and 40125 are a missing
 * permission. 40300 and 40301 are a bad advertiser id, not a missing permission, so they stay `rejected`.
 * 40016, 40100 and 40133 are throttling. Codes from 50000 and maintenance or "try again" task codes retry.
 * Any other non-zero code is `rejected`.
 */
export const CODE_OK = 0;
export const AUTH_CODES: ReadonlySet<number> = new Set([40101, 40102, 40104, 40105, 40106]);
export const PERMISSION_CODES: ReadonlySet<number> = new Set([40001, 40125]);
export const RATE_LIMIT_CODES: ReadonlySet<number> = new Set([40016, 40100, 40133]);

/** Export task status (Create a lead download task): `SUCCEED` is done, `FAILED` is done and refused. */
export const TASK_DONE = 'SUCCEED';
export const TASK_FAILED = 'FAILED';

/**
 * ⚑4 A boolean of this name on a lead read. It is not in the lead-webhook sample or the download CSV sample,
 * so only a real test lead can confirm it. When it is present and true, the lead is stored as a test.
 */
export const TEST_LEAD_FLAG = 'is_test';

/** How long one poll waits for the export task before giving up for this run (the next run retries). */
export const TASK_MAX_WAIT_MS = 60_000;
export const TASK_POLL_INTERVAL_MS = 3_000;

// ---- errors ----------------------------------------------------------------------------------------------------------

/**
 * `unavailable`: timeout, network, 5xx, a body we cannot read (retry). `rate_limit`: TikTok is throttling us (retry later,
 * never a lost lead). `auth`: the token is refused (expired, revoked: the connection is broken, Reconnect).
 * `permission`: signed in, but a permission (Leads Retrieval) is missing. `rejected`: any other refusal.
 */
export type TiktokErrorKind = 'unavailable' | 'rate_limit' | 'auth' | 'permission' | 'rejected';

export class TiktokError extends Error {
  readonly kind: TiktokErrorKind;
  /** TikTok's own numeric code, when it sent one. Safe to log: it is a number. */
  readonly code: number | null;
  constructor(kind: TiktokErrorKind, code: number | null = null) {
    super(`tiktok request failed (${kind})`);
    this.name = 'TiktokError';
    this.kind = kind;
    this.code = code;
  }
}

/** Transient trouble: the queue should retry rather than lose the work. */
export const isTransient = (err: unknown): boolean =>
  err instanceof TiktokError && (err.kind === 'unavailable' || err.kind === 'rate_limit');

const kindOfCode = (code: number): TiktokErrorKind => {
  if (AUTH_CODES.has(code)) return 'auth';
  if (PERMISSION_CODES.has(code)) return 'permission';
  if (RATE_LIMIT_CODES.has(code)) return 'rate_limit';
  // 5xxxx is a service error (appendix). 60001 is maintenance. 40201 is "task not ready", 40202 says retry.
  if ((code >= 50000 && code < 60000) || code === 60001 || code === 40201 || code === 40202) {
    return 'unavailable';
  }
  return 'rejected';
};

const codeOfBody = (body: unknown): number | null => {
  const parsed = z.object({ code: z.number() }).safeParse(body);
  return parsed.success ? parsed.data.code : null;
};

/** A failure at the HTTP level (no 200): 401 and 429 mean what they say; the body's code can say more. */
function fromHttp(f: HttpFailure): TiktokError {
  if (f.kind === 'unavailable') return new TiktokError('unavailable');
  const code = codeOfBody(f.body);
  if (code !== null && code !== CODE_OK) return new TiktokError(kindOfCode(code), code);
  if (f.status === 401) return new TiktokError('auth', code);
  if (f.status === 403) return new TiktokError('permission', code);
  if (f.status === 429) return new TiktokError('rate_limit', code);
  return new TiktokError('rejected', code);
}

// ---- transport -------------------------------------------------------------------------------------------------------

const net = fetcher();
/** Tests stub the network with fixtures; `undefined` restores the real `fetch` and resets the circuit breaker. */
export const setTiktokFetch = (f: Fetcher | undefined) => {
  net.set(f);
  getCircuitBreaker('tiktok').reset();
};

const envelope = z.object({
  code: z.number(),
  message: z.string().optional(),
  data: z.unknown().optional(),
});

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type CallOptions = {
  method?: 'GET' | 'POST';
  /** Query string of a GET, or the JSON body of a POST. Never log it: it can hold the app secret. */
  params?: Record<string, JsonValue>;
  token?: string;
};

/** One call: HTTP and the `code` of the envelope are mapped to a TiktokError; `data` is parsed by `schema`. */
async function call<T extends z.ZodType>(
  schema: T,
  path: string,
  o: CallOptions = {},
): Promise<z.infer<T>> {
  const method = o.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (o.token) headers['Access-Token'] = o.token;
  let url = `${API_BASE}${path}`;
  const init: RequestInit = { method, headers };
  if (method === 'GET' && o.params) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(o.params)) {
      const flat = typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
      q.set(k, flat ? String(v) : JSON.stringify(v));
    }
    url += `?${q.toString()}`;
  } else if (o.params) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(o.params);
  }
  const out = await jsonFetch(envelope, url, init, fromHttp, {
    fetch: net.fetch,
    circuit: 'tiktok',
    retries: method === 'GET' ? 1 : 0,
  });
  if (out.code !== CODE_OK) throw new TiktokError(kindOfCode(out.code), out.code);
  const data = schema.safeParse(out.data ?? {});
  if (!data.success) throw new TiktokError('unavailable'); // a shape we do not know is never trusted
  return data.data;
}

// ---- sign in ---------------------------------------------------------------------------------------------------------

/** The portal the person is sent to. `state` is our signed claim; nothing else is trusted on return. */
export function authUrl(app: TiktokEnv, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ app_id: app.appId, state, redirect_uri: redirectUri });
  return `${AUTH_PORTAL}?${q.toString()}`;
}

const id = z.union([z.string().min(1), z.number()]).transform(String);

const tokenData = z.object({
  access_token: z.string().min(1),
  advertiser_ids: z.array(id).default([]),
  /**
   * Marketing API access tokens do not expire, and this response has no refresh token (Obtain a long-term
   * access token; Authorization FAQs). A lifetime is stored only when TikTok sends one. There is no refresh
   * exchange: refreshing a Marketing API token is return code 40107.
   */
  expires_in: z.number().positive().optional(),
});

export type TiktokGrant = { accessToken: string; advertiserIds: string[]; expiresAt: Date | null };

/** The `auth_code` TikTok returned → an access token and the advertisers the person shared. */
export async function exchangeAuthCode(
  app: TiktokEnv,
  authCode: string,
  now: Date = new Date(),
): Promise<TiktokGrant> {
  const d = await call(tokenData, PATHS.token, {
    method: 'POST',
    params: { app_id: app.appId, secret: app.appSecret, auth_code: authCode },
  });
  return {
    accessToken: d.access_token,
    advertiserIds: d.advertiser_ids,
    expiresAt: d.expires_in ? new Date(now.getTime() + d.expires_in * 1000) : null,
  };
}

// ---- advertisers and forms -------------------------------------------------------------------------------------------

const advertiserList = z.object({
  list: z
    .array(z.object({ advertiser_id: id, advertiser_name: z.string().default('') }))
    .default([]),
});

export type TiktokAdvertiser = { id: string; name: string };

/** The ad accounts this token can use, with their names (a name is shown in the hub; only the token is secret). */
export async function listAdvertisers(app: TiktokEnv, token: string): Promise<TiktokAdvertiser[]> {
  const d = await call(advertiserList, PATHS.advertisers, {
    token,
    params: { app_id: app.appId, secret: app.appSecret },
  });
  return d.list.map((a) => ({ id: a.advertiser_id, name: a.advertiser_name }));
}

const formList = z.object({
  list: z.array(z.object({ page_id: id, page_name: z.string().default('') })).default([]),
});

export type TiktokForm = { id: string; name: string };

/** The advertiser's instant forms (lead generation only). First page of up to 100: a client has a handful. */
export async function listForms(token: string, advertiserId: string): Promise<TiktokForm[]> {
  const d = await call(formList, PATHS.forms, {
    token,
    params: {
      advertiser_id: advertiserId,
      business_type: LEAD_FORM_BUSINESS_TYPE,
      page: 1,
      page_size: 100,
    },
  });
  return d.list.map((f) => ({ id: f.page_id, name: f.page_name }));
}

const fieldList = z.object({
  list: z
    .array(z.object({ field_name: z.string(), field_type: z.string().optional() }))
    .default([]),
});

export type TiktokField = { key: string; type: string | null };

/** The questions of one form (a convenience for the default mapping: a failure must not stop the connect). */
export async function formFields(
  token: string,
  advertiserId: string,
  formId: string,
): Promise<TiktokField[]> {
  const d = await call(fieldList, PATHS.fields, {
    token,
    params: { advertiser_id: advertiserId, page_id: formId },
  });
  return d.list.map((f) => ({ key: f.field_name, type: f.field_type ?? null }));
}

/**
 * Asks TikTok to push new leads to our webhook. The body is the documented subscription:
 * app id and secret at the top, the token and advertiser inside `subscription_detail`.
 * Resolves when TikTok accepted it.
 */
export async function subscribeLeads(
  app: TiktokEnv,
  token: string,
  advertiserId: string,
  callbackUrl: string,
): Promise<void> {
  await call(z.unknown(), PATHS.subscribe, {
    method: 'POST',
    token,
    params: {
      app_id: app.appId,
      secret: app.appSecret,
      subscribe_entity: 'LEAD',
      callback_url: callbackUrl,
      subscription_detail: { access_token: token, advertiser_id: advertiserId },
    },
  });
}

/** Pages of LEAD subscriptions we will walk before refusing to disconnect (page size is the documented maximum). */
const MAX_SUBSCRIPTION_PAGES = 20;

const leadSubscription = z.object({
  subscription_id: id,
  callback_url: z.string(),
  subscription_detail: z.object({ advertiser_id: id.optional() }).optional(),
});

const subscriptionPage = z.object({
  subscriptions: z.array(leadSubscription),
  page_info: z.object({ total_page: z.number().int().positive() }),
});

export type LeadSubscription = {
  subscriptionId: string;
  callbackUrl: string;
  advertiserId: string | null;
};

/**
 * Every LEAD subscription on this app (Get subscription details of a developer app, v1.3, checked 2026-12-13).
 * A page we cannot read throws, so the caller does not delete a secret while a webhook may still be live.
 */
export async function listLeadSubscriptions(
  app: TiktokEnv,
  token: string,
): Promise<LeadSubscription[]> {
  const out: LeadSubscription[] = [];
  for (let page = 1; page <= MAX_SUBSCRIPTION_PAGES; page += 1) {
    const d = await call(subscriptionPage, PATHS.subscriptions, {
      token,
      params: {
        app_id: app.appId,
        secret: app.appSecret,
        subscribe_entity: 'LEAD',
        page,
        page_size: 1000,
      },
    });
    for (const s of d.subscriptions) {
      out.push({
        subscriptionId: s.subscription_id,
        callbackUrl: s.callback_url,
        advertiserId: s.subscription_detail?.advertiser_id ?? null,
      });
    }
    if (page >= d.page_info.total_page) return out;
  }
  throw new TiktokError('unavailable');
}

/**
 * Cancels one subscription (Cancel a subscription, v1.3, checked 2026-12-13).
 * `subscription_id` comes from `listLeadSubscriptions`; create does not store it.
 */
export async function unsubscribeLead(
  app: TiktokEnv,
  token: string,
  subscriptionId: string,
): Promise<void> {
  await call(z.object({ subscription_id: id.optional() }), PATHS.unsubscribe, {
    method: 'POST',
    token,
    params: { app_id: app.appId, secret: app.appSecret, subscription_id: subscriptionId },
  });
}

/**
 * Revokes the long-term token (Revoke a long-term access token, v1.3, checked 2026-12-13).
 * The caller treats a failure as a warning: the local row is still removed.
 */
export async function revokeAccessToken(app: TiktokEnv, token: string): Promise<void> {
  await call(
    z.object({ app_id: z.string().optional(), advertiser_ids: z.array(id).optional() }),
    PATHS.revoke,
    {
      method: 'POST',
      token,
      params: { app_id: app.appId, secret: app.appSecret, access_token: token },
    },
  );
}

// ---- leads -----------------------------------------------------------------------------------------------------------

const rawLead = z.object({
  lead_id: id,
  page_id: id,
  create_time: z.union([z.string(), z.number()]).optional(),
  campaign_id: id.optional(),
  campaign_name: z.string().optional(),
  ad_id: id.optional(),
  [TEST_LEAD_FLAG]: z.boolean().optional(), // ⚑4
  fields: z
    .array(
      z.object({
        field_name: z.string(),
        field_type: z.string().optional(),
        value: z.string().default(''),
      }),
    )
    .default([]),
});

export type TiktokLead = {
  id: string;
  formId: string;
  /** TikTok's own timestamp, untouched (a number or a string: the processor turns it into a date). */
  createTime: string | number | null;
  campaignId: string | null;
  campaignName: string | null;
  adId: string | null;
  isTest: boolean;
  fields: { name: string; type: string | null; value: string }[];
};

const leadOf = (r: z.infer<typeof rawLead>): TiktokLead => ({
  id: r.lead_id,
  formId: r.page_id,
  createTime: r.create_time ?? null,
  campaignId: r.campaign_id ?? null,
  campaignName: r.campaign_name ?? null,
  adId: r.ad_id ?? null,
  isTest: r[TEST_LEAD_FLAG] === true,
  fields: r.fields.map((f) => ({ name: f.field_name, type: f.field_type ?? null, value: f.value })),
});

/**
 * Unix seconds or milliseconds, or a datetime. The download sample writes
 * `2020-06-24 12:18:11(UTC+00:00)` and the page says the file is UTC+0, so a string with no zone is UTC.
 * Null when the value cannot be read (the caller decides; a poll must not treat that as "now").
 */
export function createTimeMs(createTime: string | number | null | undefined): number | null {
  if (createTime === null || createTime === undefined) return null;
  const asNumber =
    typeof createTime === 'number'
      ? createTime
      : typeof createTime === 'string' && /^\d+$/.test(createTime.trim())
        ? Number(createTime)
        : null;
  if (asNumber !== null) {
    return Number.isFinite(asNumber) ? (asNumber > 1e12 ? asNumber : asNumber * 1000) : null;
  }
  if (typeof createTime !== 'string' || createTime.trim() === '') return null;
  const raw = createTime.trim();
  const utc = raw.match(/^(.*)\(UTC([+-]\d{2}:\d{2})\)$/);
  const rest = (utc?.[1] ?? raw).trim();
  const zone = utc ? (utc[2] === '+00:00' || utc[2] === '-00:00' ? 'Z' : utc[2]) : null;
  const text = zone
    ? `${rest.replace(' ', 'T')}${zone}`
    : /(?:Z|[+-]\d{2}:?\d{2})$/.test(rest)
      ? rest
      : `${rest.replace(' ', 'T')}Z`;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * ⚑5 One lead by id. The path is `lead/get/` (API reference). The method (GET, like the test-lead read) and the
 * `data.lead` wrapper are not on a page this check could open, so both stay as the fixture has them.
 */
export async function getLead(
  token: string,
  advertiserId: string,
  formId: string,
  leadId: string,
): Promise<TiktokLead> {
  const d = await call(z.object({ lead: rawLead }), PATHS.leadGet, {
    token,
    params: { advertiser_id: advertiserId, page_id: formId, lead_id: leadId },
  });
  return leadOf(d.lead);
}

const taskCreated = z.object({ task_id: id });
const taskStatus = z.object({ status: z.string(), file_type: z.string().optional() });

export type DownloadWindow = { from: Date; to: Date };

/** Columns before the form's own questions, in the Download leads sample. */
const CSV_META = new Set([
  'lead id',
  'created_time',
  'ad_id',
  'ad_name',
  'adgroup_id',
  'adgroup_name',
  'campaign_id',
  'campaign_name',
  'form_id',
  'form_name',
]);

/** The sample writes `0` where an id is absent. */
const idOrNull = (value: string | undefined): string | null => {
  const t = (value ?? '').trim();
  return t === '' || t === '0' ? null : t;
};

/** One CSV document. Quoted cells and `""` follow the usual CSV rules; the sample itself has no quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  const pushRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i] ?? '';
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      pushRow();
    } else cell += c;
  }
  // A quote that never closes would swallow every later row into one cell. Refuse the file.
  if (quoted) throw new TiktokError('unavailable');
  if (cell !== '' || row.length > 0) pushRow();
  return rows;
}

/** One form's file: its leads, or a zip we do not read, plus rows dropped for a bad cell count. */
export type LeadFile = {
  zip: boolean;
  leads: TiktokLead[];
  /** Rows whose cell count was not the header's. They are not leads and the boundary is not guessed. */
  droppedRows: number;
};

/**
 * The download sample: a header row, then one lead per row. Question columns are everything that is not metadata.
 * A file that is not that header is not a lead list. A row with a different cell count is dropped, not repaired:
 * an unquoted comma must not become two answers.
 */
function leadsFromCsv(text: string, formId: string): { leads: TiktokLead[]; droppedRows: number } {
  const rows = parseCsv(text);
  const header = rows[0]?.map((h) => h.trim()) ?? [];
  if (!header.includes('lead id') || !header.includes('created_time')) {
    throw new TiktokError('unavailable');
  }
  const width = header.length;
  const at = (cells: string[], name: string) => cells[header.indexOf(name)] ?? '';
  const leads: TiktokLead[] = [];
  let droppedRows = 0;
  for (const cells of rows.slice(1)) {
    if (cells.length !== width) {
      droppedRows += 1;
      continue;
    }
    const leadId = at(cells, 'lead id').trim();
    if (leadId === '') continue;
    const fields = header.flatMap((name, i) => {
      if (CSV_META.has(name)) return [];
      const value = (cells[i] ?? '').trim();
      return value === '' ? [] : [{ name, type: null, value }];
    });
    leads.push({
      id: leadId,
      formId: idOrNull(at(cells, 'form_id')) ?? formId,
      createTime: at(cells, 'created_time').trim() || null,
      campaignId: idOrNull(at(cells, 'campaign_id')),
      campaignName: idOrNull(at(cells, 'campaign_name')),
      adId: idOrNull(at(cells, 'ad_id')),
      isTest: false,
      fields,
    });
  }
  return { leads, droppedRows };
}

/** A download answer: a CSV file, or a JSON error envelope (Download leads). */
async function downloadCsv(token: string, advertiserId: string, taskId: string): Promise<string> {
  const q = new URLSearchParams({ advertiser_id: advertiserId, task_id: taskId });
  let res: Response;
  try {
    res = await net.fetch(`${API_BASE}${PATHS.leadTaskDownload}?${q.toString()}`, {
      method: 'GET',
      headers: { 'Access-Token': token, accept: 'text/csv, application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch {
    throw new TiktokError('unavailable');
  }
  let text: string;
  try {
    text = await readBoundedText(res, MAX_RESPONSE_BYTES * 2);
  } catch {
    throw new TiktokError('unavailable');
  }
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (trimmed.startsWith('{')) {
    let body: unknown;
    try {
      body = JSON.parse(trimmed) as unknown;
    } catch {
      throw new TiktokError('unavailable');
    }
    const code = codeOfBody(body);
    if (code !== null && code !== CODE_OK) throw new TiktokError(kindOfCode(code), code);
    throw new TiktokError(res.ok ? 'unavailable' : 'rejected', code);
  }
  if (!res.ok) throw new TiktokError(res.status >= 500 ? 'unavailable' : 'rejected');
  return text;
}

/**
 * Leads of one form, then only those created inside `window`. The task itself has no time filter (Create a lead
 * download task): it is created and polled with POST, and a finished task is a CSV file (or a zip when the file is
 * over 10MB). ⚑ A zip is not unpacked here: that form is skipped and the other forms still run. ⚑ No `x-lead-region` header: `eu` and `us` are separate lead stores,
 * and which one a client needs depends on where that ad targets. Waits at most `maxWaitMs`, then `unavailable`.
 */
export async function downloadLeads(
  token: string,
  advertiserId: string,
  formId: string,
  window: DownloadWindow,
  opts: {
    maxWaitMs?: number;
    intervalMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<LeadFile> {
  const maxWaitMs = opts.maxWaitMs ?? TASK_MAX_WAIT_MS;
  const intervalMs = opts.intervalMs ?? TASK_POLL_INTERVAL_MS;
  const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const base = { advertiser_id: advertiserId, page_id: formId };

  const created = await call(taskCreated, PATHS.leadTask, { method: 'POST', token, params: base });
  const attempts = Math.max(1, Math.ceil(maxWaitMs / intervalMs));
  let fileType: string | null = null;
  let done = false;
  for (let i = 0; i < attempts; i++) {
    const s = await call(taskStatus, PATHS.leadTask, {
      method: 'POST',
      token,
      params: { ...base, task_id: created.task_id },
    });
    if (s.status === TASK_FAILED) throw new TiktokError('rejected');
    if (s.status === TASK_DONE) {
      fileType = s.file_type ?? null;
      done = true;
      break;
    }
    if (i < attempts - 1) await sleep(intervalMs);
  }
  if (!done) throw new TiktokError('unavailable');
  // ⚑ A zip is the documented form of a CSV over 10MB. It is not unpacked (no new dependency). This form is
  // skipped; the caller keeps going with the other forms. The next poll tries this form again.
  if (fileType === 'zip') return { zip: true, leads: [], droppedRows: 0 };
  const parsed = leadsFromCsv(await downloadCsv(token, advertiserId, created.task_id), formId);
  return {
    zip: false,
    droppedRows: parsed.droppedRows,
    leads: parsed.leads.filter((l) => {
      const ms = createTimeMs(l.createTime);
      return ms !== null && ms >= window.from.getTime() && ms <= window.to.getTime();
    }),
  };
}
