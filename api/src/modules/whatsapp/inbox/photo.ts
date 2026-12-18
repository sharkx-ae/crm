import { and, eq } from 'drizzle-orm';
import { type WaMediaResponse, waMediaType } from '../../../contracts/whatsapp.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { waMedia } from '../schema.ts';

// R7 S1: the bytes of one stored photo, for the BFF to serve. Read as the signed-in user, so row-level security decides:
// staff see every client, a client user only its own (another client's photo is a 404, like a photo that is not ready).
// Only `ready` rows with an allowed image type are served; the stored type is checked again here, never trusted blindly.
export async function getMessagePhoto(
  session: ResolvedSession,
  projectId: string,
  messageId: string,
): Promise<WaMediaResponse> {
  const [row] = await withTenant({ userId: session.userId, role: session.role }, (tx) =>
    tx
      .select({ mime: waMedia.mime, bytes: waMedia.bytes })
      .from(waMedia)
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
  return { mediaType: mediaType.data, bytes: row.bytes.toString('base64') };
}
