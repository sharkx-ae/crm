import type { JobName } from '../../contracts/jobs.ts';

// Retry policy of every queue in CONTRACTS §5 (plan §6.7). Shared by the producer (lib/queue, which makes sure the
// queue exists before the first send) and the worker registry. Times are seconds. With `retryBackoff` the delay grows
// roughly as retryDelay * 2^retryCount with jitter.
/** Retries after the first attempt of `wa.message.send`; the handler knows it is on the last one. */
export const MAX_SEND_RETRIES = 3;

export type QueuePolicy = {
  retryLimit: number;
  retryDelay?: number;
  retryBackoff?: boolean;
  expireInSeconds?: number;
  deleteAfterSeconds?: number;
  /** UTC cron; the worker schedules it once the queue has a handler. */
  cron?: string;
};

export const queuePolicies: Record<JobName, QueuePolicy> = {
  // A history row can hold thousands of messages: the default 15 minutes could expire a job mid-run (F3b §1).
  'webhook.process': { retryLimit: 5, retryDelay: 10, retryBackoff: true, expireInSeconds: 1800 },
  'wa.history.process': {
    retryLimit: 5,
    retryDelay: 10,
    retryBackoff: true,
    expireInSeconds: 1800,
  },
  'wa.history.sync': { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 3600 },
  // F3b sweep: re-queues stuck webhook rows and runs the history-sync watchdog. The worker schedules it once it has a handler.
  // R7: one photo download. A few spaced retries for 429/5xx and a slow Meta; then the row is `failed` and the label stays.
  'wa.media.fetch': { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 300 },
  // R8: one staff reply. Retries only for Meta trouble; the row is `failed` (with Retry in the UI) after the last one.
  'wa.message.send': {
    retryLimit: MAX_SEND_RETRIES,
    retryDelay: 15,
    retryBackoff: true,
    // R15: an attempt may upload a file (60 s) and then send (10 s). Four of them still end before the 15 min sweep.
    expireInSeconds: 180,
  },
  'meta.sweep': { retryLimit: 0, cron: '*/5 * * * *' },
  'conversion.send': { retryLimit: 8, retryDelay: 10, retryBackoff: true },
  'conversion.sweep': { retryLimit: 0, cron: '* * * * *' },
  'integration.health': { retryLimit: 0, cron: '*/5 * * * *' },
  // F9a: a poll may wait up to ~60 s on the platform's export task (plan §4.5), so the 15 min default is plenty. A failed
  // run is retried; the next sweep also starts a fresh one, and ingest is idempotent, so a repeat costs nothing.
  'lead.poll': { retryLimit: 2, retryDelay: 60, retryBackoff: true, expireInSeconds: 600 },
  'lead.poll.sweep': { retryLimit: 0, cron: '*/15 * * * *' },
  'automation.timer': { retryLimit: 3 },
  'task.reminder': { retryLimit: 3 },
  // Alerts and reminders only: invite, code and reset mails carry a secret and are sent directly, never queued.
  'email.send': { retryLimit: 5, retryDelay: 30, retryBackoff: true, deleteAfterSeconds: 86_400 },
  'csv.import': { retryLimit: 3, retryDelay: 15, retryBackoff: true, expireInSeconds: 1800 },
  // M4: a missed minute is caught by the next one (rows older than ten minutes are never sent late).
  'push.dispatch': { retryLimit: 0, cron: '* * * * *' },
  maintenance: { retryLimit: 0, cron: '0 3 * * *' },
};
