import { and, eq } from 'drizzle-orm';
import { type WaMediaResponse, waMediaType } from '../../../contracts/whatsapp.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { canonicalFileName, isInline } from '../file-type.ts';
import { waMedia, waMessages } from '../schema.ts';

// R7 S1, R15 S1: the bytes of one stored file (photo, video, voice note, document), for the BFF to serve. Read as the
// signed-in user, so row-level security decides: staff see every client, a client user only its own (another client's
// file is a 404, like a file that is not ready). Only `ready` rows with an allowed type are served; the stored type is
// checked again here, never trusted blindly. A document is always a download; the rest is shown inline (D6).
export async function getMessagePhoto(
  session: ResolvedSession,
  projectId: string,
  messageId: string,
): Promise<WaMediaResponse> {
  const [row] = await withTenant({ userId: session.userId, role: session.role }, (tx) =>
    tx
      .select({
        mime: waMedia.mime,
        bytes: waMedia.bytes,
        fileName: waMedia.fileName,
        messageType: waMessages.type,
      })
      .from(waMedia)
      .innerJoin(waMessages, eq(waMessages.id, waMedia.messageId))
      .where(
        and(
          eq(waMedia.messageId, messageId),
          eq(waMedia.projectId, projectId),
          eq(waMedia.status, 'ready'),
        ),
      )
      .limit(1),
  );
  const mediaType = waMediaType.safeParse(row?.mime);
  if (!row?.bytes || !mediaType.success) throw new AppError('NOT_FOUND');
  return {
    mediaType: mediaType.data,
    bytes: row.bytes.toString('base64'),
    disposition: isInline(row.messageType, mediaType.data) ? 'inline' : 'attachment',
    // Stored names are already canonical; checked again so an older row cannot download under another type's name.
    fileName: canonicalFileName(row.fileName, mediaType.data),
  };
}
