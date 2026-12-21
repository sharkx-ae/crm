import { createLogger } from '../../lib/log/index.ts';
import { MAX_SEND_RETRIES } from '../../lib/queue/policy.ts';
import { closeStuckSend, deliverMessage } from '../../modules/whatsapp/send-worker.ts';
import type { JobHandler } from '../run-job.ts';

// R8: `wa.message.send` sends one staff reply. The log line is an outcome code: no text, phone, wamid or token.
const log = createLogger('info', { service: 'worker' });

export const waMessageSend: JobHandler<'wa.message.send'> = async (data, job) => {
  try {
    const outcome = await deliverMessage(data, job.retryCount);
    log.info('wa send', { outcome });
  } catch (err) {
    // The last attempt broke on something other than Meta (the database, a bug): there is no next run, so the row leaves
    // `pending` now (`unconfirmed` if the call may have gone out). If this fails too, meta.sweep closes it later.
    if (job.retryCount >= MAX_SEND_RETRIES) {
      await closeStuckSend(data.projectId, data.messageId).catch(() => undefined);
    }
    throw err;
  }
};

/** A fixed tag: alerts group per queue, never per message. */
export const waMessageSendTag = (): string => 'send';
