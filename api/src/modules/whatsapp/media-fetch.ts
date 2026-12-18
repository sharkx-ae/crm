import { and, eq, sql } from 'drizzle-orm';
import { waMediaType } from '../../contracts/whatsapp.ts';
import type { Keyring } from '../../lib/crypto/index.ts';
import { getCryptoEnv, getMetaEnv, type MetaEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { emitChange, withSystem } from '../../lib/tenant/index.ts';
import { getToken } from '../integrations/connect/store.ts';
import { integrations } from '../integrations/hub/schema.ts';
import { downloadMedia, GraphError, getMediaInfo, MAX_MEDIA_BYTES } from './graph.ts';
import { MAX_MEDIA_ATTEMPTS } from './media.ts';
import { waConversations, waMedia, waMessages, waNumbers } from './schema.ts';

// R7 S1: `wa.media.fetch` downloads one customer photo from Meta and stores its bytes. The token is opened here, inside the
// worker, for the one call that needs it: it is not logged, stored, queued or put in an error. Nothing here logs or returns
// a media id, a caption, a size or bytes: the outcome is one code.

export type MediaOutcome =
  | 'ready' // stored
  | 'skipped' // gone, or already ready or failed
  | 'failed' // given up: the thread keeps its label
  | 'not_configured'; // this worker has no Meta settings or token key

export type MediaDeps = { meta?: MetaEnv | null; ring?: Keyring | null };

export type MediaJob = { messageId: string; projectId: string };

type Claimed = { mediaId: string; declaredMime: string | null; attempts: number; token: string };

const allowed = (mime: string | null | undefined): mime is (typeof waMediaType.options)[number] =>
  waMediaType.safeParse(mime).success;

/** What the first bytes say the file is. Meta's `mime_type` is a claim; this is the evidence, and what gets stored. */
export function sniffImage(b: Buffer): (typeof waMediaType.options)[number] | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    b.length >= 12 &&
    b.subarray(0, 4).toString('latin1') === 'RIFF' &&
    b.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Trouble that can pass: Meta down (5xx, timeout), throttled (HTTP 429 or Meta's rate-limit codes) or a token Meta
 * refused for now (401, code 190). These are retried by the queue; anything else (expired id, wrong type) is final.
 */
const RATE_CODES = new Set([4, 17, 32, 613, 80007]);
function retryable(err: GraphError): boolean {
  return (
    err.kind === 'unavailable' ||
    err.status === 429 ||
    err.status === 401 ||
    err.code === 190 ||
    (err.code !== null && RATE_CODES.has(err.code))
  );
}

async function markFailed(projectId: string, messageId: string): Promise<'failed'> {
  await withSystem(projectId, (tx) =>
    tx
      .update(waMedia)
      .set({ status: 'failed', bytes: null })
      .where(and(eq(waMedia.messageId, messageId), eq(waMedia.status, 'pending'))),
  );
  return 'failed';
}

export async function fetchMedia(job: MediaJob, deps: MediaDeps = {}): Promise<MediaOutcome> {
  const { projectId, messageId } = job;
  const meta = deps.meta === undefined ? getMetaEnv() : deps.meta;
  const ring = deps.ring === undefined ? getCryptoEnv() : deps.ring;
  if (!meta || !ring) {
    await reportError({
      source: 'job',
      fingerprint: 'wa.media:not_configured',
      message: 'the worker has no Meta settings or token key, so photos cannot be downloaded',
    });
    return 'not_configured';
  }

  // 1. Claim the row (one more attempt, written before the call) and open the token for this number's WABA.
  const claimed = await withSystem(
    projectId,
    async (tx): Promise<Claimed | 'skip' | 'no_token'> => {
      const [row] = await tx
        .select({
          mediaId: waMedia.mediaId,
          mime: waMedia.mime,
          status: waMedia.status,
          attempts: waMedia.attempts,
          wabaId: waNumbers.wabaId,
        })
        .from(waMedia)
        .innerJoin(waMessages, eq(waMessages.id, waMedia.messageId))
        .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
        .innerJoin(waNumbers, eq(waNumbers.id, waConversations.numberId))
        .where(eq(waMedia.messageId, messageId))
        .for('update', { of: waMedia })
        .limit(1);
      if (!row || row.status !== 'pending') return 'skip';
      await tx
        .update(waMedia)
        .set({ attempts: sql`${waMedia.attempts} + 1` })
        .where(eq(waMedia.messageId, messageId));
      const [integration] = await tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'whatsapp')))
        .limit(1);
      if (!integration) return 'no_token';
      let token: string | null = null;
      try {
        token =
          (
            await getToken(tx, ring, {
              projectId,
              integrationId: integration.id,
              accountRef: row.wabaId,
            })
          )?.value ?? null;
      } catch {
        token = null;
      }
      if (!token) return 'no_token';
      return { mediaId: row.mediaId, declaredMime: row.mime, attempts: row.attempts + 1, token };
    },
  );
  if (claimed === 'skip') return 'skipped';
  // A disconnected number has no token: its photos stay labels (a reconnect does not bring them back).
  if (claimed === 'no_token') return markFailed(projectId, messageId);

  // 2. Meta: the short-lived URL, then the bytes. A refusal (expired, unknown, wrong type, too big) is final; Meta's own
  //    trouble is retried by the queue, and on the last attempt the photo stays a label.
  const gc = { appId: meta.appId, appSecret: meta.appSecret, graphVersion: meta.graphVersion };
  let bytes: Buffer;
  try {
    const info = await getMediaInfo(gc, claimed.token, claimed.mediaId);
    if (info.size !== null && info.size > MAX_MEDIA_BYTES)
      return await markFailed(projectId, messageId);
    if (!allowed(info.mime ?? claimed.declaredMime)) return await markFailed(projectId, messageId);
    bytes = await downloadMedia(gc, claimed.token, info.url, MAX_MEDIA_BYTES);
  } catch (err) {
    if (err instanceof GraphError && retryable(err) && claimed.attempts < MAX_MEDIA_ATTEMPTS) {
      throw new Error('Meta is not answering for a photo download; the queue will retry');
    }
    return markFailed(projectId, messageId);
  }

  // 3. What is stored is what the bytes are: an allowed image of at most 5 MB, whatever Meta said it was.
  const mime = sniffImage(bytes);
  if (!mime || bytes.length === 0 || bytes.length > MAX_MEDIA_BYTES) {
    return markFailed(projectId, messageId);
  }
  const stored = await withSystem(projectId, async (tx) => {
    const done = await tx
      .update(waMedia)
      .set({ status: 'ready', bytes, size: bytes.length, mime })
      .where(and(eq(waMedia.messageId, messageId), eq(waMedia.status, 'pending')))
      .returning({ id: waMedia.messageId });
    if (done.length === 0) return false;
    // The open thread learns of the picture the way it learns of a new message (the change feed names the chat).
    const [msg] = await tx
      .select({ conversationId: waMessages.conversationId })
      .from(waMessages)
      .where(eq(waMessages.id, messageId))
      .limit(1);
    if (msg) await emitChange(tx, 'message', projectId, msg.conversationId);
    return true;
  });
  return stored ? 'ready' : 'skipped';
}
