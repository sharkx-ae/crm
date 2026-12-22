import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { waMediaResponse } from '../../../../../../../contracts/whatsapp.ts';
import { apiCall } from '../../../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../../../lib/api/error.ts';

// R7, R15: one WhatsApp file (photo, video, voice note, document) in a chat. Same-origin GET with the session cookie; the browser never calls the api and never
// talks to Meta. The api checks the person's access (a client user only sees its own client's photos). Never cached: a
// photo is tenant data. Anything but a stored photo answers 404 with an empty body, so a missing photo and another
// client's photo look the same.
export const dynamic = 'force-dynamic';

const EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'application/msword': 'doc',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

/** A download header: an ASCII fallback plus the real name (RFC 5987). The name is customer content: never logged. */
function attachment(name: string | null | undefined, mime: string): string {
  const ascii = (name ?? '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;%]/g, '_')
    .trim();
  const fallback = ascii || `file.${EXT[mime] ?? 'bin'}`;
  const full = name ? `; filename*=UTF-8''${encodeURIComponent(name)}` : '';
  return `attachment; filename="${fallback}"${full}`;
}

const empty = (status: number) =>
  new NextResponse(null, { status, headers: { 'cache-control': 'private, no-store' } });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ projectId: string; messageId: string }> },
): Promise<NextResponse> {
  const params = z
    .object({ projectId: z.uuid(), messageId: z.uuid() })
    .safeParse(await context.params);
  if (!params.success) return empty(404);
  try {
    const photo = await apiCall(
      waMediaResponse,
      `/projects/${params.data.projectId}/whatsapp/messages/${params.data.messageId}/media`,
    );
    return new NextResponse(new Uint8Array(Buffer.from(photo.bytes, 'base64')), {
      status: 200,
      headers: {
        'content-type': photo.mediaType,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        // R15 D6: a document is always a download; photos, video and voice notes are shown inline.
        'content-disposition':
          photo.disposition === 'inline' ? 'inline' : attachment(photo.fileName, photo.mediaType),
        // Opened on its own, the file may run or load nothing.
        'content-security-policy':
          "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'",
      },
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return empty(401);
    if (err instanceof ApiError && err.status < 500) return empty(404);
    return empty(502);
  }
}
