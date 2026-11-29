import { sweepConversions } from '../../modules/conversion/index.ts';
import type { JobHandler } from '../run-job.ts';

// F11a: `conversion.sweep` (cron every minute). Re-queues pending or silently retrying Meta rows (a crash between the
// status commit and the enqueue never loses an event).
export const conversionSweep: JobHandler<'conversion.sweep'> = async () => {
  await sweepConversions();
};

export const conversionSweepTag = (): string => 'sweep';
