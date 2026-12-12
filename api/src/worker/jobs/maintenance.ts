import { sql } from 'drizzle-orm';
import { withSystem } from '../../lib/tenant/index.ts';
import type { JobHandler } from '../run-job.ts';

const DAY = 86_400_000;
const BATCH_SIZE = 1000;
const MAX_BATCHES = 50;

export type PruneResult = {
  rateLimits: number;
  authTokens: number;
  sessions: number;
  trustedDevices: number;
  errorLog: number;
  changeFeed: number;
  webhookEvents: number;
  csvImports: number;
  waPendingNames: number;
  notifications: number;
};

async function pruneBatched(deleteBatch: () => ReturnType<typeof sql>): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const count = await withSystem(null, async (tx) => {
      const res = await tx.execute(deleteBatch());
      return Number(res.rowCount ?? 0);
    });
    total += count;
    if (count < BATCH_SIZE) break;
  }
  return total;
}

/**
 * Daily prune (plan §4.1): per-table batched deletes using rowCount (no RETURNING).
 * rate-limit windows older than a day, tokens expired for over a week, expired sessions and trusted devices,
 * error_log older than 90 days, change_feed older than 7 days (through the `change_feed_prune` policy),
 * webhook_events processed over 30 days ago (or permanently stuck with sweep_count >= 10 after 30 days),
 * finished csv_imports after 7 days (staged/running after 1 day), stale wa_pending_names after 30 days,
 * and old notifications after 90/180 days. `now` is injected so tests move the clock.
 */
export async function prune(now: Date = new Date()): Promise<PruneResult> {
  const ago = (ms: number) => new Date(now.getTime() - ms);

  const rateLimitsCount = await pruneBatched(
    () => sql`
      delete from rate_limits
      where ctid in (
        select ctid from rate_limits where window_start < ${ago(DAY)} limit ${BATCH_SIZE}
      )`,
  );

  const authTokensCount = await pruneBatched(
    () => sql`
      delete from auth_tokens
      where id in (
        select id from auth_tokens where expires_at < ${ago(7 * DAY)} limit ${BATCH_SIZE}
      )`,
  );

  const sessionsCount = await pruneBatched(
    () => sql`
      delete from sessions
      where id in (
        select id from sessions where expires_at < ${now} limit ${BATCH_SIZE}
      )`,
  );

  const trustedDevicesCount = await pruneBatched(
    () => sql`
      delete from trusted_devices
      where id in (
        select id from trusted_devices where expires_at < ${now} limit ${BATCH_SIZE}
      )`,
  );

  const errorLogCount = await pruneBatched(
    () => sql`
      delete from error_log
      where id in (
        select id from error_log where created_at < ${ago(90 * DAY)} limit ${BATCH_SIZE}
      )`,
  );

  // The policy compares with the database clock (7 days); the explicit bound keeps the result testable.
  const changeFeedCount = await pruneBatched(
    () => sql`
      delete from change_feed
      where id in (
        select id from change_feed where at < ${ago(7 * DAY)} limit ${BATCH_SIZE}
      )`,
  );

  const webhookEventsCount = await pruneBatched(
    () => sql`
      delete from webhook_events
      where id in (
        select id from webhook_events
        where (processed_at is not null and processed_at < ${ago(30 * DAY)})
           or (processed_at is null and sweep_count >= 10 and received_at < ${ago(30 * DAY)})
        limit ${BATCH_SIZE}
      )`,
  );

  // csv_imports_prune: finished rows after 7 days, staged or running rows left for a day.
  const csvImportsCount = await pruneBatched(
    () => sql`
      delete from csv_imports
      where id in (
        select id from csv_imports
        where finished_at < ${ago(7 * DAY)}
           or (status in ('staged', 'running') and created_at < ${ago(DAY)})
        limit ${BATCH_SIZE}
      )`,
  );

  const waPendingNamesCount = await pruneBatched(
    () => sql`
      delete from wa_pending_names
      where id in (
        select id from wa_pending_names where created_at < ${ago(30 * DAY)} limit ${BATCH_SIZE}
      )`,
  );

  const notificationsCount = await pruneBatched(
    () => sql`
      delete from notifications
      where id in (
        select id from notifications
        where (read_at is not null and read_at < ${ago(90 * DAY)})
           or created_at < ${ago(180 * DAY)}
        limit ${BATCH_SIZE}
      )`,
  );

  return {
    rateLimits: rateLimitsCount,
    authTokens: authTokensCount,
    sessions: sessionsCount,
    trustedDevices: trustedDevicesCount,
    errorLog: errorLogCount,
    changeFeed: changeFeedCount,
    webhookEvents: webhookEventsCount,
    csvImports: csvImportsCount,
    waPendingNames: waPendingNamesCount,
    notifications: notificationsCount,
  };
}

export const maintenance: JobHandler<'maintenance'> = async () => {
  await prune();
};
