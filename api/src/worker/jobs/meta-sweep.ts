import { createLogger } from '../../lib/log/index.ts';
import { sweepUnprocessed } from '../../modules/webhooks/index.ts';
import { watchSyncs } from '../../modules/whatsapp/index.ts';
import type { JobHandler } from '../run-job.ts';

// F3b: `meta.sweep` (cron every 5 minutes). Re-queues webhook rows that were stored but never processed, then runs the
// history-sync watchdog. Integer counts only in the log.
const log = createLogger('info', { service: 'worker' });

export const metaSweep: JobHandler<'meta.sweep'> = async () => {
  const swept = await sweepUnprocessed();
  if (swept.requeued > 0 || swept.failed > 0 || swept.stuck > 0) log.info('meta sweep', swept);
  const watched = await watchSyncs();
  if (watched.enqueued > 0 || watched.missed > 0 || watched.done > 0)
    log.info('wa sync watch', watched);
};

export const metaSweepTag = (): string => 'sweep';
