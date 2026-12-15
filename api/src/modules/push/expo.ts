import type { PushMessage } from './payload.ts';

// Sending through Expo's push service with plain fetch (no SDK). Expo forwards to APNs and FCM with the credentials
// stored in EAS. The service answers one "ticket" per message, in order.
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const CHUNK = 100; // Expo accepts up to 100 messages per request

export type Ticket = { status: 'ok' } | { status: 'error'; error: string | null };

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{
  ok: boolean;
  json(): Promise<unknown>;
}>;

export async function sendExpoPush(
  messages: PushMessage[],
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  accessToken?: string,
): Promise<Ticket[]> {
  const out: Ticket[] = [];
  for (let i = 0; i < messages.length; i += CHUNK) {
    const chunk = messages.slice(i, i + CHUNK);
    let tickets: Ticket[];
    try {
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(chunk),
      });
      const body = (await res.json()) as {
        data?: { status?: string; details?: { error?: string } }[];
      };
      tickets = chunk.map((_, idx) => {
        const t = body.data?.[idx];
        if (t?.status === 'ok') return { status: 'ok' };
        return { status: 'error', error: t?.details?.error ?? null };
      });
      if (!res.ok) tickets = chunk.map(() => ({ status: 'error', error: null }));
    } catch {
      // The service is unreachable: nothing was sent, and the caller decides (here: leave the rows to expire).
      tickets = chunk.map(() => ({ status: 'error', error: 'network' }));
    }
    out.push(...tickets);
  }
  return out;
}
