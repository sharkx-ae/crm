import type { PgBoss } from 'pg-boss';
import type { JobName, JobPayload } from '../contracts/jobs.ts';
import { queuePolicies } from '../lib/queue/policy.ts';
import { processTimer } from '../modules/automation/index.ts';
import { csvImport } from '../modules/integrations/csv/import-job.ts';
import { processReminder } from '../modules/tasks/index.ts';
import { conversionSend, conversionTag } from './jobs/conversion-send.ts';
import { conversionSweep, conversionSweepTag } from './jobs/conversion-sweep.ts';
import { emailSend, emailTag } from './jobs/email.ts';
import { integrationHealth } from './jobs/health.ts';
import { leadPoll, leadPollSweep, leadPollSweepTag, leadPollTag } from './jobs/lead-poll.ts';
import { maintenance } from './jobs/maintenance.ts';
import { metaSweep, metaSweepTag } from './jobs/meta-sweep.ts';
import { waHistorySync, waHistorySyncTag } from './jobs/wa-history-sync.ts';
import { webhookProcess, webhookTag } from './jobs/webhook-process.ts';
import { type JobHandler, runJob } from './run-job.ts';

// Every queue in CONTRACTS §5 with its retry policy (lib/queue/policy.ts). A queue without a `handler` still exists, so
// producers can send to it; its owner fills the slot in the feature that consumes it (F3 webhooks, F11 conversions,
// F14 integration health...). A cron is scheduled only once its queue has a handler.
export type Entry<N extends JobName> = {
  handler?: JobHandler<N>;
  tag?: (data: JobPayload<N>) => string;
};
export type Registry = { [N in JobName]: Entry<N> };

export const registry: Registry = {
  'webhook.process': { handler: webhookProcess, tag: webhookTag }, // one dispatcher: Lead Ads and Google (F5/F6), WhatsApp (F3b)
  'wa.history.sync': { handler: waHistorySync, tag: waHistorySyncTag },
  'meta.sweep': { handler: metaSweep, tag: metaSweepTag },
  'conversion.send': { handler: conversionSend, tag: conversionTag }, // F11a: Meta; the Google sender is F11b
  'conversion.sweep': { handler: conversionSweep, tag: conversionSweepTag }, // F11a, cron every minute
  'integration.health': { handler: integrationHealth }, // F14a, cron every 5 minutes
  'lead.poll': { handler: leadPoll, tag: leadPollTag }, // F9a: polls one connected integration (TikTok; LinkedIn in F9b)
  'lead.poll.sweep': { handler: leadPollSweep, tag: leadPollSweepTag }, // F9a, cron every 15 minutes
  'automation.timer': {
    handler: (data) => processTimer(data).then(() => undefined),
    tag: (data) => data.kind,
  }, // F12
  'task.reminder': {
    handler: (data) => processReminder(data).then(() => undefined),
    tag: () => 'reminder',
  }, // F8b
  'email.send': { handler: emailSend, tag: emailTag },
  'csv.import': { handler: csvImport, tag: () => 'csv' },
  maintenance: { handler: maintenance },
};

type Logger = { info(msg: string, data?: Record<string, unknown>): void };

/** Creates every queue, attaches the handlers that exist and schedules their crons. Safe to run on every boot. */
export async function registerQueues(
  boss: PgBoss,
  log: Logger,
  entries: Registry = registry,
  policies = queuePolicies,
  workOptions: { pollingIntervalSeconds?: number } = {},
): Promise<string[]> {
  const working: string[] = [];
  for (const name of Object.keys(entries) as JobName[]) {
    const { cron, ...policy } = policies[name];
    await boss.createQueue(name, policy);
    const entry = entries[name] as Entry<JobName>;
    if (!entry.handler) continue;
    await boss.work(
      name,
      { includeMetadata: true, batchSize: 1, ...workOptions },
      runJob(name, entry.handler as JobHandler<JobName>, {
        tag: entry.tag as never,
        log: logger(log),
      }),
    );
    if (cron) await boss.schedule(name, cron, {}, { tz: 'UTC' });
    working.push(name);
  }
  log.info('queues registered', { queues: Object.keys(entries).length, working });
  return working;
}

const logger = (log: Logger) => ({
  info: (m: string, d?: Record<string, unknown>) => log.info(m, d),
  warn: (m: string, d?: Record<string, unknown>) => log.info(m, d),
  error: (m: string, d?: Record<string, unknown>) => log.info(m, d),
  debug: () => undefined,
});
