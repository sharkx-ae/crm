import { and, asc, eq, lt } from 'drizzle-orm';
import { createLogger } from '../../lib/log/index.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projects } from '../projects/schema.ts';
import { waMedia } from './schema.ts';

// R7: queueing and sweeping photo downloads. No Graph and no token here: the download itself is `media-fetch.ts`, run by
// the worker. Nothing in this file logs a media id, a caption or a byte: counts only.

/** How many tries a photo gets before it stays a label. The job policy retries Graph trouble; the sweep covers lost jobs. */
export const MAX_MEDIA_ATTEMPTS = 4;
/** A `pending` row younger than this still has its job in flight; the sweep leaves it alone. */
const SWEEP_AFTER_MS = 10 * 60_000;
/** One sweep requeues at most this many rows per client, so a big history import drains over several runs. */
const SWEEP_BATCH = 100;

const log = createLogger('info', { service: 'worker' });
type Enqueue = typeof defaultEnqueue;

/**
 * Queues the download of one photo. Call it AFTER the transaction that stored the row has committed. A failed enqueue is
 * not an error: the row is `pending` and the sweep queues it again.
 */
export async function queueMediaFetch(
  projectId: string,
  messageId: string,
  enqueue: Enqueue = defaultEnqueue,
): Promise<void> {
  try {
    await enqueue(
      'wa.media.fetch',
      { messageId, projectId },
      { singletonKey: `media:${messageId}`, singletonSeconds: 600 },
    );
  } catch {
    // The sweep picks the row up within minutes.
  }
}

/**
 * Re-queues `pending` photos that have no live job: older than ten minutes and still under the attempt limit. A row that
 * used up its attempts is not selected, so the sweep never loops on it (the worker marks it `failed`).
 */
export async function sweepMedia(
  o: { now?: Date; enqueue?: Enqueue } = {},
): Promise<{ requeued: number }> {
  const now = o.now ?? new Date();
  const send = o.enqueue ?? defaultEnqueue;
  const before = new Date(now.getTime() - SWEEP_AFTER_MS);
  const ids = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  let requeued = 0;
  for (const { id: projectId } of ids) {
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({ messageId: waMedia.messageId, attempts: waMedia.attempts })
        .from(waMedia)
        .where(and(eq(waMedia.status, 'pending'), lt(waMedia.createdAt, before)))
        .orderBy(asc(waMedia.createdAt))
        .limit(SWEEP_BATCH),
    );
    for (const r of rows) {
      if (r.attempts >= MAX_MEDIA_ATTEMPTS) {
        // Its last run died before it could write `failed` (a crash): close it here so it cannot be picked again.
        await withSystem(projectId, (tx) =>
          tx
            .update(waMedia)
            .set({ status: 'failed' })
            .where(and(eq(waMedia.messageId, r.messageId), eq(waMedia.status, 'pending'))),
        );
        continue;
      }
      await queueMediaFetch(projectId, r.messageId, send);
      requeued += 1;
    }
  }
  return { requeued };
}

export function logSweep(requeued: number): void {
  if (requeued > 0) log.info('wa media sweep', { requeued });
}
