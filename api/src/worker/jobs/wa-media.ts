import { createLogger } from '../../lib/log/index.ts';
import { fetchMedia } from '../../modules/whatsapp/media-fetch.ts';
import type { JobHandler } from '../run-job.ts';

// R7: `wa.media.fetch` downloads one WhatsApp photo. The log line is an outcome code: no message id, no media id, no
// caption, no size, no token (the job payload holds only the message and client ids).
const log = createLogger('info', { service: 'worker' });

export const waMediaFetch: JobHandler<'wa.media.fetch'> = async (data) => {
  const outcome = await fetchMedia(data);
  log.info('wa media', { outcome });
};

/** A fixed tag: alerts group per queue, never per message. */
export const waMediaFetchTag = (): string => 'media';
