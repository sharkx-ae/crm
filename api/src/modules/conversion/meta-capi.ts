import { createHash } from 'node:crypto';
import { z } from 'zod';
import { appSecretProof, base, bearer, call, GraphError } from '../whatsapp/graph.ts';

// Meta Conversions API sender for CRM lead-stage events (F11a). Plain `fetch` through the shared Graph client: bounded
// timeout, Zod-parsed response, and an error that never carries the token, the URL or the body.
//
// Field names follow Meta's "Conversions API for CRM" guide and its parameter reference. Everything not confirmed there
// is marked ⚑ and must be checked against a real dataset in Events Manager (staging `test_event_code`) before go-live:
//   · `action_source: 'system_generated'`, `custom_data.event_source: 'crm'` and `custom_data.lead_event_source` are the
//     documented CRM markers. ⚑ `lead_event_source` is free text in Meta's example ("Salesforce"); we send the CRM name.
//   · `user_data.lead_id` is the Lead Ads id, sent unhashed. `em`/`ph` are sha256 hex of the normalised value.
//   · ⚑ `fbc` from a bare `fbclid`: built as `fb.1.<ms the lead was created>.<fbclid>` (Meta's documented fbc shape).
//     There is no field that takes an fbclid on its own. `fbp` is never captured by our forms, so it is never sent.
//   · ⚑ `appsecret_proof` on a dataset token: a token generated in Events Manager is not issued to our app, so Meta may
//     reject the proof. It is sent only when META_APP_SECRET is set; drop it if Meta answers "Invalid appsecret_proof".
//   · ⚑ Meta refuses an `event_time` older than 7 days: such an event ends as a 4xx (failed), never retried.

export const CRM_NAME = 'SharkX CRM';

export type CapiConfig = { graphVersion: string; appSecret?: string | undefined };

export type CapiIdentity = {
  email: string | null;
  phoneE164: string | null;
  /** Meta Lead Ads lead id (leads.external_id when the source is `meta`). */
  leadId: string | null;
  fbclid: string | null;
  /** When the lead was created: the creation time inside `fbc`. */
  leadCreatedAt: Date;
};

export const sha256Hex = (v: string): string =>
  createHash('sha256').update(v, 'utf8').digest('hex');

/** Trimmed and lowercased, as Meta asks before hashing. Anything without an `@` is not an address. */
export function normaliseEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v?.includes('@') ? v : null;
}

/** Digits only with the country code: no `+`, spaces, dashes or leading zeros. */
export function normalisePhoneDigits(raw: string | null | undefined): string | null {
  const v = raw?.replace(/\D/g, '').replace(/^0+/, '');
  return v && v.length >= 7 ? v : null;
}

export type UserData = { em?: string[]; ph?: string[]; lead_id?: string; fbc?: string };

/** Null when the lead has nothing Meta can match on (the row is then skipped, never sent empty). */
export function buildUserData(id: CapiIdentity): UserData | null {
  const email = normaliseEmail(id.email);
  const phone = normalisePhoneDigits(id.phoneE164);
  const leadId = id.leadId && /^\d{5,24}$/.test(id.leadId) ? id.leadId : null;
  const fbclid = id.fbclid?.trim() || null;
  const data: UserData = {
    ...(email ? { em: [sha256Hex(email)] } : {}),
    ...(phone ? { ph: [sha256Hex(phone)] } : {}),
    ...(leadId ? { lead_id: leadId } : {}),
    ...(fbclid ? { fbc: `fb.1.${id.leadCreatedAt.getTime()}.${fbclid}` } : {}),
  };
  return Object.keys(data).length > 0 ? data : null;
}

export type CapiEvent = {
  event_name: string;
  /** Unix seconds: the moment the status changed, never the send time. */
  event_time: number;
  event_id: string;
  action_source: 'system_generated';
  user_data: UserData;
  custom_data: { event_source: 'crm'; lead_event_source: string };
};

export function buildEvent(o: {
  eventName: string;
  eventId: string;
  changedAt: Date;
  userData: UserData;
}): CapiEvent {
  return {
    event_name: o.eventName,
    event_time: Math.floor(o.changedAt.getTime() / 1000),
    event_id: o.eventId,
    action_source: 'system_generated',
    user_data: o.userData,
    custom_data: { event_source: 'crm', lead_event_source: CRM_NAME },
  };
}

// Meta always answers a 2xx with `events_received`. A 2xx without it, or with 0, did not record our event: not a success
// (the retry is safe, event_id de-duplicates).
const eventsResponse = z
  .object({ events_received: z.number().int().min(1) })
  .passthrough();

/** One or more events (up to 1000) to `POST /{dataset}/events`. Resolves on 2xx; throws `GraphError` otherwise. */
export async function postEvents(
  cfg: CapiConfig,
  o: {
    datasetId: string;
    token: string;
    events: CapiEvent[];
    testEventCode?: string | undefined;
  },
): Promise<void> {
  if (o.events.length === 0) return;
  if (o.events.length > 1000) {
    throw new Error('meta CAPI batch exceeds 1000 events');
  }
  const graph = { appId: '', appSecret: cfg.appSecret ?? '', graphVersion: cfg.graphVersion };
  const proof = cfg.appSecret
    ? `?${new URLSearchParams({ appsecret_proof: appSecretProof(graph, o.token) }).toString()}`
    : '';
  const body = await call(
    eventsResponse,
    `${base(graph)}/${encodeURIComponent(o.datasetId)}/events${proof}`,
    {
      method: 'POST',
      headers: { ...bearer(o.token), 'content-type': 'application/json' },
      body: JSON.stringify({
        data: o.events,
        ...(o.testEventCode ? { test_event_code: o.testEventCode } : {}),
      }),
    },
  );
  // A partial accept (events_received < batch size) must not mark every row sent.
  if (body.events_received < o.events.length) {
    throw new GraphError('rejected', { status: 200, code: 1 });
  }
}

/** One event to `POST /{dataset}/events`. Resolves on 2xx; throws `GraphError` otherwise. */
export async function postEvent(
  cfg: CapiConfig,
  o: { datasetId: string; token: string; event: CapiEvent; testEventCode?: string | undefined },
): Promise<void> {
  await postEvents(cfg, {
    datasetId: o.datasetId,
    token: o.token,
    events: [o.event],
    testEventCode: o.testEventCode,
  });
}

// Graph "try again later" codes that can arrive with a 400: 1 and 2 (temporary), 4, 17, 32, 613 and 80004 (rate limits),
// 341 (application limit). ⚑ The list is from Meta's error reference; extend it when a real answer shows another.
const RETRY_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 80004]);

export type Classified = { retry: boolean; code: string };

/** Short code only: never the payload, the token or any personal data. */
export function classify(err: unknown): Classified {
  if (!(err instanceof GraphError)) return { retry: true, code: 'unexpected' };
  const status = err.status;
  if (err.kind === 'unavailable') {
    return { retry: true, code: status ? `http_${status}` : 'network' };
  }
  const code = `http_${status ?? 0}_code_${err.code ?? 0}`;
  const retry = status === 429 || (err.code !== null && RETRY_CODES.has(err.code));
  return { retry, code };
}
