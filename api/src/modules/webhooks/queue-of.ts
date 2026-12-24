// Which queue a stored delivery is processed on. A WhatsApp `history` delivery can hold thousands of messages, so it has its
// own queue; everything else (live messages, statuses, leads) stays on `webhook.process`.

/** The same rule as {@link queueOfPayload} for SQL: `payload @> HISTORY_PROBE`. */
export const HISTORY_PROBE = JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'history' }] }],
});

type Loose = { object?: unknown; entry?: unknown; changes?: unknown; field?: unknown } | null;
const list = (v: unknown): Loose[] => (Array.isArray(v) ? (v as Loose[]) : []);

export function queueOfPayload(payload: unknown): 'webhook.process' | 'wa.history.process' {
  const body = payload as Loose | undefined;
  const history =
    body?.object === 'whatsapp_business_account' &&
    list(body.entry).some((e) => list(e?.changes).some((c) => c?.field === 'history'));
  return history ? 'wa.history.process' : 'webhook.process';
}
