import { isMetaId, WA_SIGNUP_EVENTS } from '../constants.ts';

// Embedded Signup v5 in the browser (F3a plan §6.1): the pure parts, so they unit-test without a window or the SDK.

/** One constant: v5 selects the session info below; the products come from the Facebook Login for Business configuration. */
export const ES_EXTRAS = { setup: {}, version: 'v5' } as const;

/**
 * Meta's own check is `endsWith('facebook.com')`. We keep its reach (the popup may post from www., web., business. …)
 * but only over https and only for facebook.com itself or a true subdomain, so `evilfacebook.com` and
 * `facebook.com.evil.example` fail. Which host the popup really uses is confirmed in T10.
 */
export function isMetaOrigin(origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.origin !== origin) return false;
  return url.hostname === 'facebook.com' || url.hostname.endsWith('.facebook.com');
}

/** True for a message that says it is Embedded Signup's, whatever its origin (used to log a dropped one). */
export function looksLikeSignup(raw: unknown): boolean {
  if (typeof raw === 'string') return raw.includes('WA_EMBEDDED_SIGNUP');
  return (
    typeof raw === 'object' &&
    raw !== null &&
    (raw as { type?: unknown }).type === 'WA_EMBEDDED_SIGNUP'
  );
}

/** Both halves must arrive (the code from FB.login, the session info from the message event) within this time. */
export const PAIRING_TIMEOUT_MS = 60_000;

const SIGNUP_EVENT_SET = new Set<string>(WA_SIGNUP_EVENTS);

export type WaSignupEvent = (typeof WA_SIGNUP_EVENTS)[number];

export type FinishSession = {
  event: WaSignupEvent;
  messagingAccountIds: string[];
  phoneNumberId: string;
  isOnBizApp: boolean;
};

export type SignupMessage =
  | { kind: 'finish'; session: FinishSession }
  | { kind: 'cancel' }
  | { kind: 'error'; code: string | null; message: string | null }
  /** A WA_EMBEDDED_SIGNUP message whose shape we do not know (v5 is new): shown as an unknown error, never trusted. */
  | { kind: 'unexpected' };

/**
 * Reads a `message` event. Returns null for anything that is not Embedded Signup's (another origin, another type, not
 * JSON): those are ignored without a trace. The browser's values are hints only; the api checks them against the token.
 */
export function parseSignupMessage(origin: string, raw: unknown): SignupMessage | null {
  if (!isMetaOrigin(origin)) return null;
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof data !== 'object' || data === null) return null;
  const msg = data as Record<string, unknown>;
  if (msg.type !== 'WA_EMBEDDED_SIGNUP') return null;

  if (typeof msg.event === 'string' && SIGNUP_EVENT_SET.has(msg.event)) {
    const d = msg.data;
    if (typeof d === 'object' && d !== null) {
      const rec = d as Record<string, unknown>;
      const ids = rec.messaging_account_ids;
      if (
        Array.isArray(ids) &&
        ids.length >= 1 &&
        ids.length <= 10 &&
        ids.every((id) => isMetaId(id)) &&
        isMetaId(rec.phone_number_id) &&
        typeof rec.is_on_biz_app === 'boolean'
      ) {
        return {
          kind: 'finish',
          session: {
            event: msg.event as WaSignupEvent,
            messagingAccountIds: ids,
            phoneNumberId: rec.phone_number_id,
            isOnBizApp: rec.is_on_biz_app,
          },
        };
      }
    }
  }

  if (msg.event === 'CANCEL') {
    const d = msg.data;
    if (
      d === undefined ||
      (typeof d === 'object' &&
        d !== null &&
        ((d as Record<string, unknown>).current_step === undefined ||
          typeof (d as Record<string, unknown>).current_step === 'string'))
    ) {
      return { kind: 'cancel' };
    }
  }

  if (msg.event === 'ERROR') {
    const d = msg.data;
    if (d === undefined || (typeof d === 'object' && d !== null)) {
      const rec = (d ?? {}) as Record<string, unknown>;
      const code = rec.error_code;
      const message = rec.error_message;
      const codeOk = code === undefined || typeof code === 'number' || typeof code === 'string';
      const msgOk = message === undefined || typeof message === 'string';
      if (codeOk && msgOk) {
        return {
          kind: 'error',
          code: code === undefined ? null : String(code),
          message: typeof message === 'string' ? message : null,
        };
      }
    }
  }

  return { kind: 'unexpected' };
}

/** `integrations.whatsapp.signupErrors.<key>`: the plain-words messages (plan §6.4 A), grouped by what to tell the person. */
export type SignupErrorKey =
  | 'appVersion'
  | 'notEligible'
  | 'personal'
  | 'notBusinessApp'
  | 'country'
  | 'limit'
  | 'qrRate'
  | 'qrFailed'
  | 'disconnecting'
  | 'otherProvider'
  | 'notEnabled';

const ERROR_CODES: Record<SignupErrorKey, readonly number[]> = {
  appVersion: [4563015],
  notEligible: [3441077],
  personal: [3441069],
  notBusinessApp: [3441148, 3441130],
  country: [3441042],
  limit: [2388098, 3441110],
  qrRate: [3441151],
  qrFailed: [3441112, 3441113, 3441127],
  disconnecting: [3441093, 3441145],
  otherProvider: [3441091, 3441079, 3441095, 2655093],
  notEnabled: [3441107, 3441126, 2655111],
};

const BY_CODE = new Map<number, SignupErrorKey>(
  (Object.entries(ERROR_CODES) as [SignupErrorKey, readonly number[]][]).flatMap(([key, codes]) =>
    codes.map((c) => [c, key] as const),
  ),
);

/** The message key for a Meta error code, or null for a code we have no wording for (the UI then shows Meta's own text). */
export function signupErrorKey(code: string | number | null): SignupErrorKey | null {
  if (code === null) return null;
  const n = typeof code === 'number' ? code : Number(code);
  return Number.isInteger(n) ? (BY_CODE.get(n) ?? null) : null;
}

export type Pairing = { code?: string; session?: FinishSession };

/** Both halves are in. */
export const pairingReady = (p: Pairing): p is { code: string; session: FinishSession } =>
  typeof p.code === 'string' && p.code !== '' && p.session !== undefined;

/** What the QR path needs from the session: `FINISH` (a new Cloud API number) is refused here and again by the api. */
export const isQrPath = (s: FinishSession): boolean =>
  s.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' && s.isOnBizApp;
