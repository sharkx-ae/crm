import { createLogger } from '../../lib/log/index.ts';
import { sweepUnprocessed } from '../../modules/webhooks/index.ts';
import type { JobHandler } from '../run-job.ts';

// F3b: `meta.sweep` (cron every 5 minutes). Re-queues webhook rows that were stored but never processed. The history-sync
// watchdog joins this job in T9. Integer counts only in the log.
const log = createLogger('info', { service: 'worker' });

export const metaSweep: JobHandler<'meta.sweep'> = async () => {
  const swept = await sweepUnprocessed();
  if (swept.requeued > 0 || swept.failed > 0 || swept.stuck > 0) log.info('meta sweep', swept);
};

export const metaSweepTag = (): string => 'sweep';
