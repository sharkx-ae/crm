import { z } from 'zod';
import { normaliseEmail, normalisePhoneDigits, sha256Hex } from '../meta-capi.ts';
import { GoogleError } from '../../integrations/google/oauth.ts';

// Google Data Manager API sender for CRM lead-stage events (F11b). Plain `fetch`: bounded timeout, Zod-parsed answer,
// and an error that never carries the token, the URL, the body or any personal data. No developer token.
//
// Request shape follows the Data Manager guide "Send events" (Google Ads offline conversions) and the `events.ingest`
// reference: POST https://datamanager.googleapis.com/v1/events:ingest, scope `auth/datamanager`. Not confirmed there
// (marked ⚑, to be checked with `validateOnly` and then one real conversion on a client's Ads account):
//   · ⚑ the shape of an error answer (we read the standard Google `error.status`) and which of them mean "retry";
//   · ⚑ how a missing or wrong conversion action is reported (we look for `CONVERSION_ACTION` in the error text);
//   · ⚑ the oldest `eventTimestamp` Google accepts (no pre-check here: the answer decides, as a failed row);
//   · ⚑ `eventSource` (we send OTHER; the guide's sample sends WEB) and the omitted `consent` (UAE clients);
//   · ⚑ Gmail address dots are not stripped before hashing (Google's enhanced-conversions rule; not in this guide).
// A conversion action must be of type "Import from clicks" (UPLOAD_CLICKS) and owned by the operating account.

const ENDPOINT = 'https://datamanager.googleapis.com/v1/events:ingest';
export const DM_TIMEOUT_MS = 10_000;

/** `rejected`: a 4xx answer. `unavailable`: timeout, network, 5xx, 429 or an answer of an unexpected shape. */
export class DataManagerError extends Error {
  readonly kind: 'unavailable' | 'rejected';
  readonly status: number | null;
  /** The Google status word (`INVALID_ARGUMENT`, `PERMISSION_DENIED`...), only when it is a plain upper-case word. */
  readonly grpc: string | null;
  readonly conversionAction: boolean;
  constructor(
    kind: 'unavailable' | 'rejected',
    f: { status?: number | null; grpc?: string | null; conversionAction?: boolean } = {},
  ) {
    super(`data manager request failed (${kind}${f.status ? ` ${f.status}` : ''})`);
    this.name = 'DataManagerError';
    this.kind = kind;
    this.status = f.status ?? null;
    this.grpc = f.grpc ?? null;
    this.conversionAction = f.conversionAction ?? false;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
let doFetch: Fetch = (input, init) => fetch(input, init);
/** Tests stub the network with hand-built answers; `undefined` restores the real `fetch`. */
export function setDataManagerFetch(f: Fetch | undefined): void {
  doFetch = f ?? ((input, init) => fetch(input, init));
}

export type GoogleIdentity = {
  email: string | null;
  phoneE164: string | null;
  gclid: string | null;
};

export type GoogleUserIdentifier = { emailAddress: string } | { phoneNumber: string };

export type GoogleEvent = {
  eventTimestamp: string;
  transactionId: string;
  eventSource: 'OTHER';
  adIdentifiers?: { gclid: string };
  userData?: { userIdentifiers: GoogleUserIdentifier[] };
};

/** The sha256 hex of the email (trimmed, lowercase) and of the phone in E.164 with its `+`, or null. */
export function hashedIdentifiers(id: GoogleIdentity): GoogleUserIdentifier[] {
  const email = normaliseEmail(id.email);
  const digits = normalisePhoneDigits(id.phoneE164);
  return [
    ...(email ? [{ emailAddress: sha256Hex(email) }] : []),
    ...(digits ? [{ phoneNumber: sha256Hex(`+${digits}`) }] : []),
  ];
}

export const GCLID = /^[A-Za-z0-9_-]{10,500}$/;

/** Null when the lead has nothing Google can match on (the row is then skipped, never sent empty). */
export function buildGoogleEvent(o: {
  eventId: string;
  changedAt: Date;
  identity: GoogleIdentity;
}): GoogleEvent | null {
  const gclid = o.identity.gclid && GCLID.test(o.identity.gclid) ? o.identity.gclid : null;
  const identifiers = hashedIdentifiers(o.identity);
  if (!gclid && identifiers.length === 0) return null;
  return {
    // RFC 3339, whole seconds: the moment the status changed, never the send time.
    eventTimestamp: `${o.changedAt.toISOString().slice(0, 19)}Z`,
    transactionId: o.eventId, // Google keeps the first event per transactionId: a resend is an adjustment, not a second conversion
    eventSource: 'OTHER',
    ...(gclid ? { adIdentifiers: { gclid } } : {}),
    ...(identifiers.length > 0 ? { userData: { userIdentifiers: identifiers } } : {}),
  };
}

export type GoogleDestination = { customerId: string; conversionActionId: string };

const ingestResponse = z.object({ requestId: z.string().min(1) }).passthrough();
const errorBody = z.object({
  error: z.object({ status: z.string().optional() }).passthrough(),
});
const PLAIN_WORD = /^[A-Z][A-Z_]{2,40}$/;

/** One event to `events:ingest`. Resolves on 2xx with a request id; throws `DataManagerError` otherwise. */
export async function postGoogleEvent(o: {
  accessToken: string;
  destination: GoogleDestination;
  event: GoogleEvent;
  validateOnly?: boolean;
}): Promise<void> {
  let res: Response;
  try {
    res = await doFetch(ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${o.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        destinations: [
          {
            operatingAccount: { accountType: 'GOOGLE_ADS', accountId: o.destination.customerId },
            productDestinationId: o.destination.conversionActionId,
          },
        ],
        encoding: 'HEX',
        events: [o.event],
        validateOnly: o.validateOnly ?? false,
      }),
      signal: AbortSignal.timeout(DM_TIMEOUT_MS),
    });
  } catch {
    throw new DataManagerError('unavailable'); // no detail: the cause can echo the URL
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const e = errorBody.safeParse(json);
    const grpc =
      e.success && e.data.error.status && PLAIN_WORD.test(e.data.error.status)
        ? e.data.error.status
        : null;
    // Read in memory only: the text of the answer is never stored or logged.
    const conversionAction = /CONVERSION_ACTION/i.test(JSON.stringify(json ?? ''));
    const transient = res.status >= 500 || res.status === 429 || res.status === 408;
    throw new DataManagerError(transient ? 'unavailable' : 'rejected', {
      status: res.status,
      grpc,
      conversionAction,
    });
  }
  if (!ingestResponse.safeParse(json).success) {
    throw new DataManagerError('unavailable', { status: res.status }); // a 2xx that did not record the event
  }
}

export type GoogleClassified = { retry: boolean; code: string };

/** Short code only: never the payload, the token or any personal data. */
export function classifyGoogle(err: unknown): GoogleClassified {
  if (err instanceof GoogleError) {
    if (err.kind === 'unavailable') return { retry: true, code: 'network' };
    return { retry: false, code: err.kind === 'revoked' ? 'google_revoked' : 'google_refused' };
  }
  if (!(err instanceof DataManagerError)) return { retry: true, code: 'unexpected' };
  if (err.kind === 'unavailable') {
    return { retry: true, code: err.status ? `http_${err.status}` : 'network' };
  }
  if (err.conversionAction) return { retry: false, code: 'conversion_action_missing' };
  return { retry: false, code: `http_${err.status ?? 0}${err.grpc ? `_${err.grpc}` : ''}` };
}
