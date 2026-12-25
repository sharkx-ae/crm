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
import { pushDispatch, pushDispatchTag } from './jobs/push-dispatch.ts';
import { waHistorySync, waHistorySyncTag } from './jobs/wa-history-sync.ts';
import { waMediaFetch, waMediaFetchTag } from './jobs/wa-media.ts';
import { waMessageSend, waMessageSendTag } from './jobs/wa-send.ts';
import { historyProcess, webhookProcess, webhookTag } from './jobs/webhook-process.ts';
import { type JobHandler, runJob } from './run-job.ts';

// Every queue in CONTRACTS §5 with its retry policy (lib/queue/policy.ts). A queue without a `handler` still exists, so
// producers can send to it; its owner fills the slot in the feature that consumes it (F3 webhooks, F11 conversions,
// F14 integration health...). A cron is scheduled only once its queue has a handler.
export type Entry<N extends JobName> = {
  handler?: JobHandler<N>;
  tag?: (data: JobPayload<N>) => string;
  /** Concurrent jobs on this worker for this queue (F15g-15). */
  localConcurrency?: number;
  /** Poll interval in seconds (higher on cron-only queues to cut idle DB QPS). */
  pollingIntervalSeconds?: number;
};
export type Registry = { [N in JobName]: Entry<N> };

// Keep the sum of localConcurrency at or under the worker DB_POOL_MAX default (16) so concurrent
// jobs cannot exhaust the pool (F15g review). Cron sweeps stay at 1; IO-bound queues share the rest.
export const registry: Registry = {
  'webhook.process': {
    handler: webhookProcess,
    tag: webhookTag,
    localConcurrency: 2,
    pollingIntervalSeconds: 0.5, // live messages: at 2 s the slots idled two thirds of the time behind a backlog
  }, // one dispatcher: Lead Ads and Google (F5/F6), WhatsApp (F3b)
  'wa.history.process': {
    handler: historyProcess,
    tag: webhookTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 2,
  }, // WhatsApp history deliveries: long rows, kept away from live traffic
  'wa.history.sync': {
    handler: waHistorySync,
    tag: waHistorySyncTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 5,
  },
  'wa.media.fetch': {
    handler: waMediaFetch,
    tag: waMediaFetchTag,
    localConcurrency: 2,
    pollingIntervalSeconds: 2,
  }, // R7: one photo download
  'wa.message.send': {
    handler: waMessageSend,
    tag: waMessageSendTag,
    localConcurrency: 2,
    pollingIntervalSeconds: 2,
  }, // R8: one staff reply
  'meta.sweep': {
    handler: metaSweep,
    tag: metaSweepTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 30,
  },
  'conversion.send': {
    handler: conversionSend,
    tag: conversionTag,
    localConcurrency: 2,
    pollingIntervalSeconds: 2,
  }, // F11a: Meta; the Google sender is F11b
  'conversion.sweep': {
    handler: conversionSweep,
    tag: conversionSweepTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 30,
  }, // F11a, cron every minute
  'integration.health': {
    handler: integrationHealth,
    localConcurrency: 1,
    pollingIntervalSeconds: 30,
  }, // F14a, cron every 5 minutes
  'lead.poll': {
    handler: leadPoll,
    tag: leadPollTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 5,
  }, // F9a: polls one connected integration (TikTok; LinkedIn in F9b)
  'lead.poll.sweep': {
    handler: leadPollSweep,
    tag: leadPollSweepTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 60,
  }, // F9a, cron every 15 minutes
  'automation.timer': {
    handler: (data) => processTimer(data).then(() => undefined),
    tag: (data) => data.kind,
    localConcurrency: 1,
    pollingIntervalSeconds: 5,
  }, // F12
  'task.reminder': {
    handler: (data) => processReminder(data).then(() => undefined),
    tag: () => 'reminder',
    localConcurrency: 1,
    pollingIntervalSeconds: 5,
  }, // F8b
  'email.send': {
    handler: emailSend,
    tag: emailTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 2,
  },
  'csv.import': {
    handler: csvImport,
    tag: () => 'csv',
    localConcurrency: 1,
    pollingIntervalSeconds: 5,
  },
  'push.dispatch': {
    handler: pushDispatch,
    tag: pushDispatchTag,
    localConcurrency: 1,
    pollingIntervalSeconds: 30,
  }, // M4, cron every minute
  maintenance: { handler: maintenance, localConcurrency: 1, pollingIntervalSeconds: 60 },
};

type Logger = {
  info(msg: string, data?: Record<string, unknown>): void;
  warn?(msg: string, data?: Record<string, unknown>): void;
  error?(msg: string, data?: Record<string, unknown>): void;
  debug?(msg: string, data?: Record<string, unknown>): void;
};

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
      {
        includeMetadata: true,
        batchSize: 1,
        ...(entry.localConcurrency ? { localConcurrency: entry.localConcurrency } : {}),
        ...(entry.pollingIntervalSeconds
          ? { pollingIntervalSeconds: entry.pollingIntervalSeconds }
          : {}),
        ...workOptions,
      },
      runJob(name, entry.handler as JobHandler<JobName>, {
        tag: entry.tag as never,
        log: wrapWorkerLogger(log),
      }),
    );
    if (cron) await boss.schedule(name, cron, {}, { tz: 'UTC' });
    working.push(name);
  }
  log.info('queues registered', { queues: Object.keys(entries).length, working });
  return working;
}

export const wrapWorkerLogger = (log: Logger) => ({
  info: (m: string, d?: Record<string, unknown>) => log.info(m, d),
  warn: (m: string, d?: Record<string, unknown>) => (log.warn ?? log.info)(m, d),
  error: (m: string, d?: Record<string, unknown>) => (log.error ?? log.info)(m, d),
  debug: (m: string, d?: Record<string, unknown>) => log.debug?.(m, d),
});
