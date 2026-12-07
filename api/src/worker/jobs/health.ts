import { createLogger } from '../../lib/log/index.ts';
import { checkIntegrationHealth } from '../../modules/integrations/hub/health-check.ts';
import type { JobHandler } from '../run-job.ts';
import { configOfWorker } from './webhook-process.ts';

// `integration.health` (CONTRACTS §5): every 5 minutes. Counts only in the log.
const log = createLogger('info', { service: 'worker' });

export const integrationHealth: JobHandler<'integration.health'> = async () => {
  const out = await checkIntegrationHealth({ cfg: configOfWorker() });
  if (out.changed > 0 || out.alerted > 0) log.info('integration health', out);
};
