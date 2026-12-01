import { createLogger } from '../../lib/log/index.ts';
import { requestHistorySync } from '../../modules/whatsapp/index.ts';
import type { JobHandler } from '../run-job.ts';

// F3b: `wa.history.sync` asks Meta for a number's contacts and chat history (Coexistence), once per step, within 24 h of
// onboarding. Meta pushes the data back as webhooks; there is no cursor (`cursor` in the payload is reserved and unused).
// The log line has the number id and an outcome code: no phone number, no token, no Meta payload.
const log = createLogger('info', { service: 'worker' });

export const waHistorySync: JobHandler<'wa.history.sync'> = async (data) => {
  const outcome = await requestHistorySync(data.numberId);
  log.info('history sync', { numberId: data.numberId, outcome });
};

/** A fixed tag: alerts group per queue, never per number. */
export const waHistorySyncTag = (): string => 'sync';
