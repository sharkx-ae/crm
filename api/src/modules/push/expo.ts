import type { PushMessage } from './payload.ts';

// Sending through Expo's push service with plain fetch (no SDK). Expo forwards to APNs and FCM with the credentials
// stored in EAS. The service answers one "ticket" per message, in order.
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const CHUNK = 100; // Expo accepts up to 100 messages per request
/** Above the 10 s fetch itself waits for a connection, so a server nobody reaches still counts as unreachable. */
export const EXPO_TIMEOUT_MS = 15_000;

export type Ticket = { status: 'ok' } | { status: 'error'; error: string | null };

/** The `error` of a message Expo may have taken although it never said so: it must not be sent again. */
export const UNCERTAIN = 'uncertain';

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

/** Expo says "too many requests" or has a fault of its own: nothing was sent and a later try can work. A 504 is not one
 * of these: something in between gave up waiting, and Expo may have the messages. */
const transient = (status: number | undefined) =>
  status !== undefined && (status === 429 || (status >= 500 && status !== 504));

/** Faults from before a connection was there, so nothing can have been sent. Any other fault (the line fell away while
 * waiting for the answer) says nothing about whether Expo has the messages. */
const NOT_CONNECTED = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);
const neverConnected = (err: unknown): boolean =>
  NOT_CONNECTED.has((err as { cause?: { code?: string } } | null)?.cause?.code ?? '');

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
    // Set when asking on in this run is pointless: the messages not yet asked for wait for the next run.
    let stop = false;
    const left = () => messages.length - i;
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
        stop = res.status === 429;
        onRefused(
          codeOf(body?.errors?.[0]?.code, `HTTP_${res.status}`),
          stop ? left() : chunk.length,
        );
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
          // No ticket at all for a message in an accepted request: it may have been taken.
          return { status: 'error', error: t ? (t.details?.error ?? null) : UNCERTAIN };
        });
        // Any other refusal (a 400, a 401) will not pass by waiting: the rows are closed.
        if (!res.ok) {
          const error = res.status === 504 ? UNCERTAIN : null;
          tickets = chunk.map(() => ({ status: 'error', error }));
        }
        // Why it was refused: one code for the whole request, or one per message. A dead token is no fault (it is deleted).
        if (!res.ok || !body.data) {
          onRefused(
            codeOf(body.errors?.[0]?.code, res.ok ? 'BAD_ANSWER' : `HTTP_${res.status}`),
            chunk.length,
          );
        } else {
          for (const t of tickets) {
            if (t.status === 'error' && t.error !== 'DeviceNotRegistered') {
              onRefused(t.error === UNCERTAIN ? 'BAD_ANSWER' : codeOf(t.error, 'UNKNOWN'), 1);
            }
          }
        }
      }
    } catch (err) {
      stop = !accepted;
      if (!accepted && !signal.aborted && neverConnected(err)) {
        // The service is unreachable: nothing was sent, and the caller decides (here: try again next minute).
        onRefused('UNREACHABLE', left());
        tickets = chunk.map(() => ({ status: 'error', error: 'network' }));
      } else {
        // A broken answer after a 200, none in time, or a line that fell away: Expo may have the messages.
        onRefused(accepted ? 'BAD_ANSWER' : signal.aborted ? 'TIMEOUT' : 'NO_ANSWER', chunk.length);
        tickets = chunk.map(() => ({ status: 'error', error: UNCERTAIN }));
      }
    }
    out.push(...tickets);
    if (stop) {
      // Too many, or an Expo that does not answer: fifty more calls of 15 s each would hold the job up for longer than
      // the rows may wait. The rest was never sent, so the next run takes it.
      while (out.length < messages.length) out.push({ status: 'error', error: 'network' });
      break;
    }
  }
  return out;
}
