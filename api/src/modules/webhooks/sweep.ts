import { sql } from 'drizzle-orm';
import { reportError } from '../../lib/errors/index.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { HISTORY_PROBE } from './queue-of.ts';

// F3b (plan D2, §6.1, §6.3): recovery for webhook rows that were stored but never processed. pg-boss alone is not enough:
// `singletonKey` dedupes only inside a fixed time bucket, so a lost or failed job can leave a row unprocessed for good.
// Correctness rests on three layers: lease + idempotent units (the handler), `processed_at` (the finish marker) and this
// sweep, which runs every 5 minutes (the job is still called `meta.sweep`; it serves every provider below).

const MIN_AGE = '10 minutes'; // a healthy row (job queued seconds ago) is never touched
const LEASE = '15 minutes'; // same lease as processWebhookRow
const RESWEEP = '30 minutes';
export const MAX_SWEEPS = 10; // about 5 hours of failures
// Every provider whose rows are processed by `webhook.process`: Meta (Lead Ads, WhatsApp), Google (F6), TikTok (F9a)
// and Snapchat (F9b). A provider missing here can leave a stored row unprocessed for good.
const PROVIDERS = ['meta', 'google', 'tiktok', 'snapchat'];
const BATCH = 100;

export type SweepResult = { requeued: number; failed: number; stuck: number };

type Picked = { id: string; sweep_count: number; history: boolean };

/**
 * Picks the oldest unprocessed rows (Meta, Google, TikTok, Snapchat) that are old enough, not leased and not swept recently, marks
 * them swept and re-queues each with a key of its own sweep generation (so the hour bucket never swallows it). A failed enqueue is
 * retried by the next generation, 30 minutes later. Rows that keep failing (`sweep_count >= 10`) stay unprocessed and are
 * never pruned; the run alerts once with their count and the count per provider (fingerprint `webhook.sweep:stuck`: it is not a Meta
 * problem by itself; no ids, no payload).
 */
export async function sweepUnprocessed(
  now: Date = new Date(),
  enqueue: typeof defaultEnqueue = defaultEnqueue,
): Promise<SweepResult> {
  const at = now.toISOString();
  // History rows are processed one at a time, so the others of an import wait for hours. While one is being processed they
  // are queued, not lost: sweeping them would use up MAX_SWEEPS and report a healthy import as stuck.
  const importRunning = sql`EXISTS (
    SELECT 1 FROM webhook_events running
    WHERE running.provider = 'meta' AND running.processed_at IS NULL
      AND running.claimed_at >= ${at}::timestamptz - ${LEASE}::interval
      AND running.payload @> ${HISTORY_PROBE}::jsonb)`;
  const { picked, stuck, byProvider } = await withSystem(null, async (tx) => {
    const rows = await tx.execute<Picked>(sql`
      SELECT id, sweep_count, payload @> ${HISTORY_PROBE}::jsonb AS history FROM webhook_events
      WHERE provider IN (${sql.join(
        PROVIDERS.map((p) => sql`${p}`),
        sql`, `,
      )})
        AND processed_at IS NULL
        AND received_at < ${at}::timestamptz - ${MIN_AGE}::interval
        AND (claimed_at IS NULL OR claimed_at < ${at}::timestamptz - ${LEASE}::interval)
        AND (swept_at IS NULL OR swept_at < ${at}::timestamptz - ${RESWEEP}::interval)
        AND sweep_count < ${MAX_SWEEPS}
        AND NOT (payload @> ${HISTORY_PROBE}::jsonb AND ${importRunning})
      ORDER BY received_at
      LIMIT ${BATCH}
      FOR UPDATE SKIP LOCKED`);
    const ids = rows.rows.map((r) => r.id);
    if (ids.length > 0) {
      await tx.execute(sql`
        UPDATE webhook_events SET swept_at = ${at}::timestamptz, sweep_count = sweep_count + 1
        WHERE id IN (${sql.join(
          ids.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`);
    }
    const stuckRows = await tx.execute<{ provider: string; n: string }>(sql`
      SELECT provider, count(*)::text AS n FROM webhook_events
      WHERE provider IN (${sql.join(
        PROVIDERS.map((p) => sql`${p}`),
        sql`, `,
      )})
        AND processed_at IS NULL AND sweep_count >= ${MAX_SWEEPS}
      GROUP BY provider`);
    const byProvider = Object.fromEntries(stuckRows.rows.map((r) => [r.provider, Number(r.n)]));
    return {
      picked: rows.rows,
      stuck: Object.values(byProvider).reduce((a, b) => a + b, 0),
      byProvider,
    };
  });

  // After the commit (the rule for every enqueue). One failed send does not stop the others.
  let requeued = 0;
  let failed = 0;
  for (const row of picked) {
    try {
      await enqueue(
        row.history ? 'wa.history.process' : 'webhook.process',
        { webhookEventId: row.id },
        { singletonKey: `${row.id}:s${row.sweep_count + 1}` },
      );
      requeued++;
    } catch {
      failed++;
    }
  }

  if (stuck > 0) {
    await reportError({
      source: 'job',
      fingerprint: 'webhook.sweep:stuck',
      message: 'webhook rows are stuck unprocessed after repeated sweeps',
      context: { count: stuck, byProvider },
    });
  }
  return { requeued, failed, stuck };
}
