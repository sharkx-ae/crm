import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { waMediaResponse } from '../../../../../../../contracts/whatsapp.ts';
import { apiCall } from '../../../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../../../lib/api/error.ts';

// R7: one WhatsApp photo in a chat. Same-origin GET with the session cookie; the browser never calls the api and never
// talks to Meta. The api checks the person's access (a client user only sees its own client's photos). Never cached: a
// photo is tenant data. Anything but a stored photo answers 404 with an empty body, so a missing photo and another
// client's photo look the same.
export const dynamic = 'force-dynamic';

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
        // Opened on its own, the file may run or load nothing.
        'content-security-policy':
          "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      },
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return empty(401);
    if (err instanceof ApiError && err.status < 500) return empty(404);
    return empty(502);
  }
}
