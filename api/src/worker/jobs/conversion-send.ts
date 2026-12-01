import { getCapiTestEventCode, getCryptoEnv, getGoogleEnv, getWorkerEnv } from '../../lib/env.ts';
import { sendConversion } from '../../modules/conversion/index.ts';
import type { JobHandler } from '../run-job.ts';

// F11a: `conversion.send`. A retryable failure throws (after the row is committed) so pg-boss retries with backoff;
// `runJob` reports the last attempt. The job data and the log carry ids only: never a name, phone, email or token.
export const conversionSend: JobHandler<'conversion.send'> = async (data, job) => {
  const env = getWorkerEnv();
  await sendConversion(data, {
    capi: { graphVersion: env.META_GRAPH_VERSION, appSecret: env.META_APP_SECRET },
    google: getGoogleEnv(),
    ring: getCryptoEnv(),
    testEventCode: getCapiTestEventCode(),
    retryCount: job.retryCount,
  });
};

export const conversionTag = (): string => 'outbox';
