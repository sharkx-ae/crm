import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { projectFaviconResponse } from '../../../../../contracts/projects.ts';
import { apiCall } from '../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../lib/api/error.ts';

// R5: the client's stored site icon. Same-origin GET with the session cookie; the browser never calls the api, and
// the api is the only caller of the client's site. Anything but a stored icon answers 404 with an empty body.
export const dynamic = 'force-dynamic';

const empty = (status: number) => new NextResponse(null, { status });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
): Promise<NextResponse> {
  const projectId = z.uuid().safeParse((await context.params).projectId);
  if (!projectId.success) return empty(404);
  try {
    const icon = await apiCall(projectFaviconResponse, `/projects/${projectId.data}/favicon`);
    return new NextResponse(new Uint8Array(Buffer.from(icon.bytes, 'base64')), {
      status: 200,
      headers: {
        'content-type': icon.mediaType,
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff',
        // An SVG icon may be opened directly: nothing in it may run or load anything.
        'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      },
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return empty(401);
    if (err instanceof ApiError && err.status < 500) return empty(404);
    return empty(502);
  }
}
