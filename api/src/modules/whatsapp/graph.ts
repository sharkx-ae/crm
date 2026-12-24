import { z } from 'zod';
import { metaId } from '../../contracts/whatsapp.ts';
import { hmacSha256 } from '../../lib/crypto/index.ts';
import {
  getCircuitBreaker,
  parseMetaUsageRetrySec,
  parseRetryAfterSec,
  readBoundedText,
} from '../integrations/_shared/http.ts';

// Thin Graph API client over `fetch` (no SDK, no dependency). Only the four calls F3a needs. Rules (plan F3a §4.1, §7.1):
// every call is bounded by a timeout; every call with a user/business token carries `appsecret_proof`; a response is
// parsed with Zod down to the fields we use; an error NEVER carries the token, the app secret, the URL or the body.

export type GraphConfig = { appId: string; appSecret: string; graphVersion: string };

/**
 * `unavailable`: timeout, network failure, 5xx or an unexpected response shape (Meta's problem, worth a retry).
 * `rejected`: Meta answered with a 4xx error body (an expired code, a missing permission...).
 */
export class GraphError extends Error {
  readonly kind: 'unavailable' | 'rejected';
  readonly status: number | null;
  readonly code: number | null;
  readonly subcode: number | null;
  readonly fbtraceId: string | null;
  readonly retryAfterSec: number | null;
  /** True when the request never left this server (circuit open), so Meta cannot have acted on it. */
  readonly notSent: boolean;

  constructor(
    kind: 'unavailable' | 'rejected',
    f: {
      status?: number | null;
      code?: number | null;
      subcode?: number | null;
      fbtraceId?: string | null;
      retryAfterSec?: number | null;
      notSent?: boolean;
    } = {},
  ) {
    super(`graph request failed (${kind}${f.status ? ` ${f.status}` : ''})`);
    this.name = 'GraphError';
    this.kind = kind;
    this.status = f.status ?? null;
    this.code = f.code ?? null;
    this.subcode = f.subcode ?? null;
    this.fbtraceId = f.fbtraceId ?? null;
    this.retryAfterSec = f.retryAfterSec ?? null;
    this.notSent = f.notSent ?? false;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
let doFetch: Fetch = (input, init) => fetch(input, init);
/** Tests stub the network with recorded-shape fixtures; `undefined` restores the real `fetch`. */
export function setGraphFetch(f: Fetch | undefined): void {
  doFetch = f ?? ((input, init) => fetch(input, init));
  getCircuitBreaker('meta').reset();
}

export const GRAPH_TIMEOUT_MS = 10_000;
/** R15: a download of up to 16 MB may take longer than a JSON call (the queue allows 300 s). */
export const DOWNLOAD_TIMEOUT_MS = 60_000;
export const MAX_GRAPH_RESPONSE_BYTES = 5 * 1024 * 1024;
let timeoutMs = GRAPH_TIMEOUT_MS;
/** Tests shorten the timeout; `undefined` restores the default. */
export function setGraphTimeout(ms: number | undefined): void {
  timeoutMs = ms ?? GRAPH_TIMEOUT_MS;
}

const errorBody = z.object({
  error: z.object({
    code: z.number().optional(),
    error_subcode: z.number().optional(),
    fbtrace_id: z.string().optional(),
  }),
});

export const base = (c: GraphConfig) => `https://graph.facebook.com/${c.graphVersion}`;

/** `HMAC-SHA256(app secret, access token)` in hex: Meta's proof that a call comes from our server. */
export const appSecretProof = (c: GraphConfig, token: string): string =>
  hmacSha256(c.appSecret, token).toString('hex');

export async function call<T extends z.ZodType>(
  schema: T,
  url: string,
  init: {
    method: 'GET' | 'POST' | 'DELETE';
    headers?: Record<string, string>;
    body?: string | FormData;
    /** A longer bound for one call (a file upload). Default: `GRAPH_TIMEOUT_MS`. */
    timeoutMs?: number;
  },
): Promise<z.infer<T>> {
  const breaker = getCircuitBreaker('meta');
  if (!breaker.allow()) {
    throw new GraphError('unavailable', { retryAfterSec: 30, notSent: true });
  }
  let res: Response;
  try {
    const { timeoutMs: bound, ...rest } = init;
    res = await doFetch(url, {
      ...rest,
      redirect: 'error',
      signal: AbortSignal.timeout(bound ?? timeoutMs),
    });
  } catch {
    breaker.recordFailure();
    throw new GraphError('unavailable'); // timeout or network: no detail (the cause can echo the URL)
  }
  let json: unknown;
  try {
    const text = await readBoundedText(res, MAX_GRAPH_RESPONSE_BYTES);
    json = text === '' ? undefined : JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const retryAfterSec =
      res.status === 429 || res.status === 503
        ? (parseRetryAfterSec(res.headers) ?? parseMetaUsageRetrySec(res.headers))
        : parseMetaUsageRetrySec(res.headers);
    const unavailable = res.status >= 500;
    if (unavailable) breaker.recordFailure();
    else breaker.recordSuccess();
    const e = errorBody.safeParse(json);
    const f = {
      status: res.status,
      code: e.success ? (e.data.error.code ?? null) : null,
      subcode: e.success ? (e.data.error.error_subcode ?? null) : null,
      fbtraceId: e.success ? (e.data.error.fbtrace_id ?? null) : null,
      retryAfterSec,
    };
    throw new GraphError(unavailable ? 'unavailable' : 'rejected', f);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    breaker.recordFailure();
    throw new GraphError('unavailable', { status: res.status });
  }
  breaker.recordSuccess();
  return parsed.data;
}

/** Calls made with the customer's business token: Bearer + `appsecret_proof` (the "Require app secret" setting is on). */
export function withToken(
  c: GraphConfig,
  token: string,
  path: string,
  query: Record<string, string> = {},
): string {
  const q = new URLSearchParams({ ...query, appsecret_proof: appSecretProof(c, token) });
  return `${base(c)}/${path}?${q.toString()}`;
}
export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

// ---- 1. code -> business token -----------------------------------------------------------------------------------

const tokenResponse = z.object({ access_token: z.string().min(1) });

/**
 * Meta documents `GET /oauth/access_token?client_id&client_secret&code`. We send the same three parameters as a
 * form-encoded POST so the app secret never sits in a URL. UNVERIFIED against real Meta until the first connect with a
 * test phone (plan T6/T10): if Meta refuses the POST, fall back to the documented GET and keep the URL out of every log.
 */
export async function exchangeCode(c: GraphConfig, code: string): Promise<{ accessToken: string }> {
  const out = await call(tokenResponse, `${base(c)}/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: c.appId,
      client_secret: c.appSecret,
      code,
    }).toString(),
  });
  return { accessToken: out.access_token };
}

// ---- 2. what is this token allowed to touch ------------------------------------------------------------------------

const debugResponse = z.object({
  data: z.object({
    app_id: z.string(),
    is_valid: z.boolean(),
    expires_at: z.number().optional(),
    granular_scopes: z
      .array(z.object({ scope: z.string(), target_ids: z.array(z.string()).optional() }))
      .optional(),
  }),
});

export type TokenInfo = {
  isValid: boolean;
  appId: string;
  /** null when Meta reports none or 0: the system-user business token normally never expires. */
  expiresAt: Date | null;
  /** The WABA ids the token was granted `whatsapp_business_management` on. The browser's ids are checked against this. */
  wabaIds: string[];
  /** The same for `whatsapp_business_messaging`, without which no message webhook arrives. */
  messagingWabaIds: string[];
};

/** `GET /debug_token` with the app token (`<app id>|<app secret>`) in the Authorization header, not in the URL. */
export async function debugToken(c: GraphConfig, token: string): Promise<TokenInfo> {
  const url = `${base(c)}/debug_token?${new URLSearchParams({ input_token: token }).toString()}`;
  const out = await call(debugResponse, url, {
    method: 'GET',
    headers: bearer(`${c.appId}|${c.appSecret}`),
  });
  const wabasOf = (scope: string): string[] => {
    const granted = (out.data.granular_scopes ?? []).filter((s) => s.scope === scope);
    return [...new Set(granted.flatMap((s) => s.target_ids ?? []))].filter(
      (id) => metaId.safeParse(id).success,
    );
  };
  return {
    isValid: out.data.is_valid,
    appId: out.data.app_id,
    expiresAt: out.data.expires_at ? new Date(out.data.expires_at * 1000) : null,
    wabaIds: wabasOf('whatsapp_business_management'),
    messagingWabaIds: wabasOf('whatsapp_business_messaging'),
  };
}

// ---- 3. the numbers of a WABA ----------------------------------------------------------------------------------

const phoneNumbersResponse = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      display_phone_number: z.string(),
      verified_name: z.string().optional(),
      is_on_biz_app: z.boolean().optional(),
      platform_type: z.string().optional(),
    }),
  ),
});

export type GraphPhoneNumber = {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  isOnBizApp: boolean;
  platformType: string | null;
};

export async function listPhoneNumbers(
  c: GraphConfig,
  token: string,
  wabaId: string,
): Promise<GraphPhoneNumber[]> {
  const url = withToken(c, token, `${encodeURIComponent(wabaId)}/phone_numbers`, {
    fields: 'id,display_phone_number,verified_name,is_on_biz_app,platform_type',
  });
  const out = await call(phoneNumbersResponse, url, { method: 'GET', headers: bearer(token) });
  return out.data.map((n) => ({
    id: n.id,
    displayPhoneNumber: n.display_phone_number,
    verifiedName: n.verified_name ?? null,
    isOnBizApp: n.is_on_biz_app === true,
    platformType: n.platform_type ?? null,
  }));
}

// ---- 4. subscribe our app to the WABA's webhooks ------------------------------------------------------------------

const successResponse = z.object({ success: z.boolean() });

/** `POST /<waba>/subscribed_apps`, no body. Idempotent on Meta's side. A `success: false` answer is a failure. */
export async function subscribeApp(c: GraphConfig, token: string, wabaId: string): Promise<void> {
  const url = withToken(c, token, `${encodeURIComponent(wabaId)}/subscribed_apps`);
  const out = await call(successResponse, url, { method: 'POST', headers: bearer(token) });
  if (!out.success) throw new GraphError('rejected', { status: 200 });
}

/**
 * `DELETE /<waba>/subscribed_apps` (Unsubscribe from a WABA, checked 2026-12-13). The token says which app.
 * A `success: false` answer is a failure. The caller treats a failure as a warning.
 */
export async function unsubscribeApp(c: GraphConfig, token: string, wabaId: string): Promise<void> {
  const url = withToken(c, token, `${encodeURIComponent(wabaId)}/subscribed_apps`);
  const out = await call(successResponse, url, { method: 'DELETE', headers: bearer(token) });
  if (!out.success) throw new GraphError('rejected', { status: 200 });
}

// ---- 5. Coexistence history sync request (F3b) --------------------------------------------------------------------------

const smbSyncResponse = z.object({ request_id: z.string().optional() });

/**
 * `POST /<phone_number_id>/smb_app_data` with `{ messaging_product: 'whatsapp', sync_type }`: asks Meta to push the Business app's
 * contacts (`smb_app_state_sync`) or chat history (`history`) as webhooks. The answer only says the request was accepted.
 * Allowed once per step, within 24 h of onboarding. Not a message send: nothing is delivered to a customer. Fixture-verified
 * only (ledger A8): the error for a repeated request is not documented.
 */
export async function requestSmbSync(
  c: GraphConfig,
  token: string,
  phoneNumberId: string,
  syncType: 'smb_app_state_sync' | 'history',
): Promise<{ requestId: string | null }> {
  const url = withToken(c, token, `${encodeURIComponent(phoneNumberId)}/smb_app_data`);
  const out = await call(smbSyncResponse, url, {
    method: 'POST',
    headers: { ...bearer(token), 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: syncType }),
  });
  return { requestId: out.request_id ?? null };
}

// ---- 6. is the number still on the Business app (F3b health probe) --------------------------------------------------------

const phoneNumberResponse = z.object({
  id: z.string(),
  is_on_biz_app: z.boolean().optional(),
  platform_type: z.string().optional(),
});

/** `isOnBizApp` is null when Meta left the field out: unknown, never read as "not on the app". */
export type GraphPhoneNumberState = { isOnBizApp: boolean | null; platformType: string | null };

/** `GET /<phone_number_id>?fields=id,is_on_biz_app,platform_type`. */
export async function getPhoneNumber(
  c: GraphConfig,
  token: string,
  phoneNumberId: string,
): Promise<GraphPhoneNumberState> {
  const url = withToken(c, token, encodeURIComponent(phoneNumberId), {
    fields: 'id,is_on_biz_app,platform_type',
  });
  const out = await call(phoneNumberResponse, url, { method: 'GET', headers: bearer(token) });
  return { isOnBizApp: out.is_on_biz_app ?? null, platformType: out.platform_type ?? null };
}

// ---- 6. Media (R7: photos in chats, R15: video, voice notes, documents) ---------------------------------------------------------------------------------------

// R15 D2: one cap for every stored file (a photo, a video, a voice note, a document).
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
// Meta's own cap for a sent photo; a larger one is refused before it is stored.
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const mediaInfoResponse = z.object({
  url: z.string().min(1),
  mime_type: z.string().optional(),
  file_size: z.union([z.number(), z.string()]).optional(),
});

/**
 * `GET /<media id>`: the short-lived download URL, the mime type and the size of one media item. The id comes from a
 * webhook (not trusted as a path: it is encoded). Throws `rejected` for a 4xx (an expired or unknown id).
 */
export async function getMediaInfo(
  c: GraphConfig,
  token: string,
  mediaId: string,
): Promise<{ url: string; mime: string | null; size: number | null }> {
  const url = withToken(c, token, encodeURIComponent(mediaId));
  const out = await call(mediaInfoResponse, url, { method: 'GET', headers: bearer(token) });
  const size = out.file_size === undefined ? null : Number(out.file_size);
  return { url: out.url, mime: out.mime_type ?? null, size: Number.isFinite(size) ? size : null };
}

// The download URL comes from Meta's answer; the business token is sent only to Meta's own hosts, over https.
const MEDIA_HOSTS = ['fbsbx.com', 'facebook.com', 'fbcdn.net', 'whatsapp.net'];
const isMediaHost = (u: URL): boolean =>
  u.protocol === 'https:' &&
  u.username === '' &&
  u.password === '' &&
  MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));

/**
 * Downloads the bytes behind a `getMediaInfo` URL, never more than `maxBytes` (a larger body is `rejected`, status 413).
 * Redirects are refused. Nothing about the URL, the token or the bytes goes into an error.
 */
export async function downloadMedia(
  c: GraphConfig,
  token: string,
  url: string,
  maxBytes: number = MAX_MEDIA_BYTES,
): Promise<Buffer> {
  void c;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new GraphError('rejected');
  }
  if (!isMediaHost(target)) throw new GraphError('rejected');
  const breaker = getCircuitBreaker('meta');
  if (!breaker.allow()) throw new GraphError('unavailable', { retryAfterSec: 30 });
  let res: Response;
  try {
    res = await doFetch(target.toString(), {
      method: 'GET',
      headers: bearer(token),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs === GRAPH_TIMEOUT_MS ? DOWNLOAD_TIMEOUT_MS : timeoutMs),
    });
  } catch {
    breaker.recordFailure();
    throw new GraphError('unavailable');
  }
  if (!res.ok) {
    const unavailable = res.status >= 500 || res.status === 429;
    if (res.status >= 500) breaker.recordFailure();
    else breaker.recordSuccess();
    await res.body?.cancel().catch(() => undefined);
    throw new GraphError(unavailable ? 'unavailable' : 'rejected', {
      status: res.status,
      retryAfterSec: parseRetryAfterSec(res.headers),
    });
  }
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new GraphError('rejected', { status: 413 });
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const reader = res.body?.getReader();
    if (!reader) throw new GraphError('unavailable', { status: res.status });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new GraphError('rejected', { status: 413 });
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof GraphError) throw err;
    breaker.recordFailure();
    throw new GraphError('unavailable');
  }
  breaker.recordSuccess();
  return Buffer.concat(chunks);
}

// ---- 7. Send a text message (R8) ---------------------------------------------------------------------------------------

const sendResponse = z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) });

/**
 * `POST /<phone_number_id>/messages` with a text body: one message to one customer who wrote first (the caller checks the
 * 24 h window). `to` is the customer's digits without a plus. Returns Meta's message id. The body goes only in the request;
 * nothing here logs or echoes it.
 */
export async function sendTextMessage(
  c: GraphConfig,
  token: string,
  phoneNumberId: string,
  to: string,
  body: string,
): Promise<{ wamid: string }> {
  const url = withToken(c, token, `${encodeURIComponent(phoneNumberId)}/messages`);
  const out = await call(sendResponse, url, {
    method: 'POST',
    headers: { ...bearer(token), 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: false, body },
    }),
  });
  const first = out.messages[0];
  if (!first) throw new GraphError('unavailable');
  return { wamid: first.id };
}

// ---- 8. Send a photo, a video or a document (R15) ------------------------------------------------------------------------

/** A file upload may take longer than a JSON call; still bounded. */
export const UPLOAD_TIMEOUT_MS = 60_000;

const uploadResponse = z.object({ id: z.string().min(1) });

/**
 * `POST /<phone_number_id>/media` (multipart): uploads one file and returns Meta's media id. The upload is not a message:
 * repeating it never reaches the customer. The bytes and the type go only in the request; nothing here logs or echoes them.
 */
export async function uploadMedia(
  c: GraphConfig,
  token: string,
  phoneNumberId: string,
  bytes: Buffer,
  mime: string,
): Promise<{ mediaId: string }> {
  const url = withToken(c, token, `${encodeURIComponent(phoneNumberId)}/media`);
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mime);
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mime }), 'file');
  const out = await call(uploadResponse, url, {
    method: 'POST',
    headers: bearer(token),
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
  return { mediaId: out.id };
}

export type MediaSend = {
  type: 'image' | 'video' | 'document';
  mediaId: string;
  caption?: string | null;
  fileName?: string | null;
};

/**
 * `POST /<phone_number_id>/messages` with an uploaded file: one message to one customer who wrote first (the caller checks
 * the 24 h window). Returns Meta's message id. Caption and file name go only in the request.
 */
export async function sendMediaMessage(
  c: GraphConfig,
  token: string,
  phoneNumberId: string,
  to: string,
  m: MediaSend,
): Promise<{ wamid: string }> {
  const url = withToken(c, token, `${encodeURIComponent(phoneNumberId)}/messages`);
  const content: Record<string, string> = { id: m.mediaId };
  if (m.caption) content.caption = m.caption;
  if (m.type === 'document' && m.fileName) content.filename = m.fileName;
  const out = await call(sendResponse, url, {
    method: 'POST',
    headers: { ...bearer(token), 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: m.type,
      [m.type]: content,
    }),
  });
  const first = out.messages[0];
  if (!first) throw new GraphError('unavailable');
  return { wamid: first.id };
}
