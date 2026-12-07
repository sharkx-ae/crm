import { and, eq, inArray, ne } from 'drizzle-orm';
import { enqueue as defaultEnqueue } from '../../../lib/queue/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { projects } from '../../projects/schema.ts';
import type { AdapterLog } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { adapterByPlatform, adapters } from './registry.ts';
import { integrations } from './schema.ts';

// F9a (plan D2): polling for every adapter that has a `poll` slot (TikTok now, LinkedIn in F9b). `sweepPolls` is the cron
// (`lead.poll.sweep`, every 15 minutes): one `lead.poll` per connected integration. `runPoll` is the job (`lead.poll`).

/** Shorter than the sweep period, so a sweep always queues a poll but a duplicate within a run is dropped. */
export const POLL_SINGLETON_SECONDS = 600;

/**
 * Enqueues one `lead.poll` per integration that is connected (or needs attention), is not in `awaiting` mode, and whose
 * adapter can poll. `singletonKey` is the integration id, so two runs of one integration never overlap. Run it after
 * reading, never inside a transaction (the house rule for every enqueue).
 */
export async function sweepPolls(
  enqueue: typeof defaultEnqueue = defaultEnqueue,
): Promise<{ enqueued: number; failed: number }> {
  const platforms = adapters.filter((a) => a.poll).map((a) => a.platform);
  if (platforms.length === 0) return { enqueued: 0, failed: 0 };
  const clients = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  let enqueued = 0;
  let failed = 0;
  for (const { id: projectId } of clients) {
    const rows = await withSystem(projectId, (tx) =>
      tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(
          and(
            inArray(integrations.platform, platforms),
            inArray(integrations.status, ['connected', 'needs_attention']),
            ne(integrations.mode, 'awaiting'),
          ),
        ),
    );
    for (const row of rows) {
      try {
        await enqueue(
          'lead.poll',
          { integrationId: row.id, projectId },
          { singletonKey: row.id, singletonSeconds: POLL_SINGLETON_SECONDS },
        );
        enqueued += 1;
      } catch {
        failed += 1; // one failed send does not stop the others; the next sweep tries again
      }
    }
  }
  return { enqueued, failed };
}

/** Polls one integration through its adapter. A platform with no `poll` (or a row that is gone) is a quiet no-op. */
export async function runPoll(
  o: { integrationId: string; projectId: string },
  cfg: ConnectConfig,
  log: AdapterLog,
  now?: Date,
): Promise<{ ingested: number; note: string | null }> {
  const row = await withSystem(o.projectId, async (tx) => {
    const [hit] = await tx
      .select({ platform: integrations.platform })
      .from(integrations)
      .where(eq(integrations.id, o.integrationId));
    return hit;
  });
  const poll = row ? adapterByPlatform.get(row.platform as never)?.poll : undefined;
  if (!poll) return { ingested: 0, note: 'no_poll' };
  return poll(o.projectId, o.integrationId, cfg, log, now);
}
