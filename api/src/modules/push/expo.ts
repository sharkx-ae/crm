import type { PushMessage } from './payload.ts';

// Sending through Expo's push service with plain fetch (no SDK). Expo forwards to APNs and FCM with the credentials
// stored in EAS. The service answers one "ticket" per message, in order.
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const CHUNK = 100; // Expo accepts up to 100 messages per request
/** Above the 10 s fetch itself waits for a connection, so a server nobody reaches still counts as unreachable. */
export const EXPO_TIMEOUT_MS = 15_000;

export type Ticket = { status: 'ok' } | { status: 'error'; error: string | null };

/** Told about every message Expo did not take: its code (never a token or a text) and how many messages. */
export type OnRefused = (code: string, messages: number) => void;

/** Expo's own codes are words. Anything else is not repeated into a log: it is outside text. */
const codeOf = (value: unknown, fallback: string): string =>
  typeof value === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(value) ? value : fallback;

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status?: number;
  json(): Promise<unknown>;
}>;

/** Expo says "too many requests" or has a fault of its own: nothing was sent and a later try can work. */
const transient = (status: number | undefined) =>
  status !== undefined && (status === 429 || status >= 500);

export async function sendExpoPush(
  messages: PushMessage[],
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  accessToken?: string,
  onRefused: OnRefused = () => undefined,
  timeoutMs: number = EXPO_TIMEOUT_MS,
): Promise<Ticket[]> {
  const out: Ticket[] = [];
  for (let i = 0; i < messages.length; i += CHUNK) {
    const chunk = messages.slice(i, i + CHUNK);
    let tickets: Ticket[];
    const signal = AbortSignal.timeout(timeoutMs);
    // Set once Expo answered 200: it has the messages, so nothing after that may send them again (M22-11).
    let accepted = false;
    try {
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(chunk),
        signal,
      });
      accepted = res.ok;
      if (!res.ok && transient(res.status)) {
        // A 429 or a 5xx: the same as an unreachable service, so the rows stay for the next minute.
        const body = (await res.json().catch(() => null)) as {
          errors?: { code?: unknown }[];
        } | null;
        onRefused(codeOf(body?.errors?.[0]?.code, `HTTP_${res.status}`), chunk.length);
        tickets = chunk.map(() => ({ status: 'error', error: 'network' }));
      } else {
        const body = ((await res.json().catch((err: unknown) => {
          if (res.ok) throw err;
          return {}; // a refusal without a readable body is still a refusal
        })) ?? {}) as {
          data?: { status?: string; details?: { error?: string } }[];
          errors?: { code?: unknown }[];
        };
        tickets = chunk.map((_, idx) => {
          const t = body.data?.[idx];
          if (t?.status === 'ok') return { status: 'ok' };
          return { status: 'error', error: t?.details?.error ?? null };
        });
        // Any other refusal (a 400, a 401) will not pass by waiting: the rows are closed.
        if (!res.ok) tickets = chunk.map(() => ({ status: 'error', error: null }));
        // Why it was refused: one code for the whole request, or one per message. A dead token is no fault (it is deleted).
        if (!res.ok || !body.data) {
          onRefused(
            codeOf(body.errors?.[0]?.code, res.ok ? 'BAD_ANSWER' : `HTTP_${res.status}`),
            chunk.length,
          );
        } else {
          for (const t of tickets) {
            if (t.status === 'error' && t.error !== 'DeviceNotRegistered') {
              onRefused(codeOf(t.error, 'UNKNOWN'), 1);
            }
          }
        }
      }
    } catch {
      if (accepted || signal.aborted) {
        // A broken answer after a 200, or none in time: Expo may have the messages, so they are not sent again.
        onRefused(accepted ? 'BAD_ANSWER' : 'TIMEOUT', chunk.length);
        tickets = chunk.map(() => ({ status: 'error', error: null }));
      } else {
        // The service is unreachable: nothing was sent, and the caller decides (here: leave the rows to expire).
        onRefused('UNREACHABLE', chunk.length);
        tickets = chunk.map(() => ({ status: 'error', error: 'network' }));
      }
    }
    out.push(...tickets);
  }
  return out;
}
