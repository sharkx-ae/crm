import { createLogger } from '../../lib/log/index.ts';
import { deliverMessage } from '../../modules/whatsapp/send-worker.ts';
import type { JobHandler } from '../run-job.ts';

// R8: `wa.message.send` sends one staff reply. The log line is an outcome code: no text, phone, wamid or token.
const log = createLogger('info', { service: 'worker' });

export const waMessageSend: JobHandler<'wa.message.send'> = async (data, job) => {
  const outcome = await deliverMessage(data, job.retryCount);
  log.info('wa send', { outcome });
};

/** A fixed tag: alerts group per queue, never per message. */
export const waMessageSendTag = (): string => 'send';
