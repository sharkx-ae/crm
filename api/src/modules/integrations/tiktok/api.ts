import { z } from 'zod';
import type { TiktokEnv } from '../../../lib/env.ts';
import { fetcher, type HttpFailure, jsonFetch } from '../_shared/http.ts';

// F9a · TikTok Business API (v1.3) over `fetch`. Same rules as the Graph and Google clients: a bounded timeout, Zod down
// to the fields we use, and an error that carries no URL, token, secret, header or body: only a kind and TikTok's own
// numeric code. See docs/specs/F9a-technical-plan.md §4 and §9.
//
// EVERYTHING that follows marked ⚑ is NOT confirmed against a real TikTok app (no credentials yet). It is a named
// constant or a single small schema so that confirming it is a one-line change. The fixtures in tests/fixtures/tiktok are
// built from the docs and say `"_shape": "docs, not recorded"` until a real payload replaces them.

// ---- ⚑ constants: paths, codes, field names -----------------------------------------------------------------------------

/** Where the person signs in (a browser URL, not an API call). */
export const AUTH_PORTAL = 'https://business-api.tiktok.com/portal/auth';

export const API_BASE = 'https://business-api.tiktok.com/open_api/v1.3/';

/**
 * ⚑3 Paths under API_BASE. The docs show both `page/lead/...` and `pages/leads/...` for the lead calls; `page/...` is
 * assumed. `leadGet` (a synchronous read of one lead by id) may not exist at all (⚑5).
 */
export const PATHS = {
  token: 'oauth2/access_token/',
  advertisers: 'oauth2/advertiser/get/',
  forms: 'page/get/',
  fields: 'page/field/get/',
  subscribe: 'subscription/subscribe/',
  leadTask: 'page/lead/task/',
  leadTaskDownload: 'page/lead/task/download/',
  leadGet: 'page/lead/get/',
} as const;

/** The only instant forms that carry leads. (⚑3 the value of `business_type`.) */
export const LEAD_FORM_BUSINESS_TYPE = 'LEAD_GEN';

/**
 * ⚑6 TikTok answers most errors with HTTP 200 and a non-zero `code` in the body. These sets name the codes we act on;
 * any other non-zero code is a plain refusal (`rejected`). The numbers come from memory of TikTok's error table, not from a
 * real response: check them on day 1 of access.
 */
export const CODE_OK = 0;
export const AUTH_CODES: ReadonlySet<number> = new Set([40101, 40102, 40104, 40105]);
export const PERMISSION_CODES: ReadonlySet<number> = new Set([40300, 40301]);
export const RATE_LIMIT_CODES: ReadonlySet<number> = new Set([40100]);

/** ⚑5 The export task: how its status reads when it is done or failed. */
export const TASK_DONE = 'SUCCEED';
export const TASK_FAILED = 'FAILED';

/** ⚑4 How a lead made with TikTok's "Create test lead" tool is marked in a lead: a boolean flag of this name. */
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

const kindOfCode = (code: number): TiktokErrorKind =>
  AUTH_CODES.has(code)
    ? 'auth'
    : PERMISSION_CODES.has(code)
      ? 'permission'
      : RATE_LIMIT_CODES.has(code)
        ? 'rate_limit'
        : 'rejected';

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
/** Tests stub the network with fixtures; `undefined` restores the real `fetch`. */
export const setTiktokFetch = net.set;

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
  const out = await jsonFetch(envelope, url, init, fromHttp, { fetch: net.fetch });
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
   * ⚑1 Do Marketing API tokens expire? Sources disagree. If TikTok sends a lifetime it is kept (seconds from now), else
   * the token is treated as having no expiry. If they do expire, a refresh-token exchange belongs here (~1 h).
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
 * ⚑5 One lead by id, read synchronously. This call may not exist: if TikTok only has the export task, the webhook path
 * uses the lead content in the webhook body instead (plan §9, D9 relaxes once ⚑2 is confirmed).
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
const taskStatus = z.object({ status: z.string() });
const taskDownload = z.object({ list: z.array(rawLead).default([]) });

export type DownloadWindow = { from: Date; to: Date };

/**
 * ⚑5 Leads of one form created inside the window. TikTok's lead API is an export task: create it, ask for its status until
 * it is done, then download. Waits at most `maxWaitMs` (the next poll retries) and throws `unavailable` when it is not
 * done by then. `sleep` is injectable so a test does not wait.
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
): Promise<TiktokLead[]> {
  const maxWaitMs = opts.maxWaitMs ?? TASK_MAX_WAIT_MS;
  const intervalMs = opts.intervalMs ?? TASK_POLL_INTERVAL_MS;
  const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const base = { advertiser_id: advertiserId, page_id: formId };

  const created = await call(taskCreated, PATHS.leadTask, {
    method: 'POST',
    token,
    params: { ...base, start_time: window.from.toISOString(), end_time: window.to.toISOString() },
  });
  const attempts = Math.max(1, Math.ceil(maxWaitMs / intervalMs));
  for (let i = 0; i < attempts; i++) {
    const s = await call(taskStatus, PATHS.leadTask, {
      token,
      params: { ...base, task_id: created.task_id },
    });
    if (s.status === TASK_FAILED) throw new TiktokError('rejected');
    if (s.status === TASK_DONE) {
      const d = await call(taskDownload, PATHS.leadTaskDownload, {
        token,
        params: { ...base, task_id: created.task_id },
      });
      return d.list.map(leadOf);
    }
    if (i < attempts - 1) await sleep(intervalMs);
  }
  throw new TiktokError('unavailable'); // not ready in time: the next run starts a fresh task
}
