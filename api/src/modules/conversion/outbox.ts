import { and, eq, inArray, lt, or } from 'drizzle-orm';
import { createLogger } from '../../lib/log/index.ts';
import { enqueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projects } from '../projects/schema.ts';
import { conversionEvents } from './schema.ts';

// Getting a pending `conversion_events` row to the `conversion.send` queue (F11a). changeStatus only writes the rows
// (D9). Two producers, both safe to repeat because the handler claims the row and ignores a final one:
//   1. right after the status change commits (`enqueuePendingConversions`), so a send starts in seconds;
//   2. a cron every minute (`sweepConversions`) for a crash between commit and enqueue, and for a lost retry job.
const log = createLogger('info', { service: 'api' });

export const SWEEP_PENDING_AFTER_MS = 30_000;
/** pg-boss backoff tops out near 21 minutes (10 s · 2^7), so a retrying row silent for longer lost its job. */
export const SWEEP_RETRYING_AFTER_MS = 30 * 60_000;

type Enqueue = typeof enqueue;

/** After the status change commits. Never throws: the mark has already succeeded, and the sweep recovers a miss. */
export async function enqueuePendingConversions(
  projectId: string,
  leadId: string,
  statusSeq: number,
  send: Enqueue = enqueue,
): Promise<number> {
  try {
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({ id: conversionEvents.id })
        .from(conversionEvents)
        .where(
          and(
            eq(conversionEvents.leadId, leadId),
            eq(conversionEvents.statusSeq, statusSeq),
            inArray(conversionEvents.platform, ['meta', 'google']),
            eq(conversionEvents.state, 'pending'),
          ),
        ),
    );
    for (const r of rows) {
      await send(
        'conversion.send',
        { conversionEventId: r.id, projectId },
        { singletonKey: r.id, singletonSeconds: 30 },
      );
    }
    return rows.length;
  } catch (err) {
    log.warn('conversion enqueue failed', {
      errorName: err instanceof Error ? err.name : 'unknown',
    });
    return 0;
  }
}

/** Re-queues Meta and Google rows stuck pending (> 30 s) or silently retrying (> 30 min). Returns how many it queued. */
export async function sweepConversions(
  o: { now?: Date; send?: Enqueue } = {},
): Promise<{ requeued: number }> {
  const now = o.now ?? new Date();
  const send = o.send ?? enqueue;
  const pendingBefore = new Date(now.getTime() - SWEEP_PENDING_AFTER_MS);
  const retryingBefore = new Date(now.getTime() - SWEEP_RETRYING_AFTER_MS);

  const ids = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  let requeued = 0;
  for (const { id: projectId } of ids) {
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({ id: conversionEvents.id })
        .from(conversionEvents)
        .where(
          and(
            inArray(conversionEvents.platform, ['meta', 'google']),
            or(
              and(
                eq(conversionEvents.state, 'pending'),
                lt(conversionEvents.createdAt, pendingBefore),
              ),
              and(
                eq(conversionEvents.state, 'retrying'),
                lt(conversionEvents.lastAttemptAt, retryingBefore),
              ),
            ),
          ),
        )
        .limit(200),
    );
    for (const r of rows) {
      // One re-queue per row per 5 minutes: a worker that is down must not pile up a job a minute.
      await send(
        'conversion.send',
        { conversionEventId: r.id, projectId },
        { singletonKey: `${r.id}:sweep`, singletonSeconds: 300 },
      );
      requeued += 1;
    }
  }
  if (requeued > 0) log.info('conversion sweep', { requeued });
  return { requeued };
}
