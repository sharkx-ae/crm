import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  WA_MAX_FILE_BYTES,
  waSendMediaRequest,
  waSendResponse,
} from '../../../../../../../contracts/whatsapp.ts';
import { apiCall } from '../../../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../../../lib/api/error.ts';
import { getWebEnv } from '../../../../../../../lib/env.ts';
import { readCappedBytes } from '../../../../../../../lib/read-capped.ts';
import { assertSameOrigin } from '../../../../../../../lib/security.ts';

// R15: staff and the client's own users send one photo, video or document in a WhatsApp chat. The file is raw bytes in the
// request body, not a Server Action (those stop at 1 MiB). The route checks the origin and the size, then passes the bytes
// on with the session; the api decides who may send, what the file is (from its bytes) and whether the window is open.
// This route never logs the file, its name or the caption.
export const dynamic = 'force-dynamic';

const noStore = { 'cache-control': 'private, no-store' };
const fail = (status: number, code: string, details?: Record<string, unknown>) =>
  NextResponse.json(
    { error: { code, ...(details ? { details } : {}) } },
    { status, headers: noStore },
  );

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; conversationId: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(request, getWebEnv().APP_URL);
  } catch (err) {
    return fail(err instanceof ApiError ? err.status : 403, 'FORBIDDEN');
  }
  const params = z
    .object({ projectId: z.uuid(), conversationId: z.uuid() })
    .safeParse(await context.params);
  if (!params.success) return fail(404, 'NOT_FOUND');
  const query = waSendMediaRequest.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return fail(422, 'VALIDATION');

  const read = await readCappedBytes(request, WA_MAX_FILE_BYTES);
  if (!read.ok) return fail(422, 'VALIDATION', { field: 'file', reason: 'too_large' });
  if (read.bytes.length === 0) return fail(422, 'VALIDATION', { field: 'file', reason: 'empty' });

  const search = new URLSearchParams({
    clientRequestId: query.data.clientRequestId,
    fileName: query.data.fileName,
    ...(query.data.caption ? { caption: query.data.caption } : {}),
  });
  try {
    const data = await apiCall(
      waSendResponse,
      `/projects/${params.data.projectId}/whatsapp/conversations/${params.data.conversationId}/media?${search}`,
      { method: 'POST', bytes: read.bytes, timeoutMs: 60_000 },
    );
    return NextResponse.json(data, { headers: noStore });
  } catch (err) {
    if (err instanceof ApiError) return fail(err.status, err.code, err.details);
    return fail(500, 'INTERNAL');
  }
}
