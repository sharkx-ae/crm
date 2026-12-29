import { dispatchPush } from '../../modules/push/index.ts';
import type { JobHandler } from '../run-job.ts';

// M4: `push.dispatch` (cron every minute). Sends the new bell rows to people's phones through Expo's push service.
export const pushDispatch: JobHandler<'push.dispatch'> = async () => {
  await dispatchPush();
};

export const pushDispatchTag = (): string => 'dispatch';
