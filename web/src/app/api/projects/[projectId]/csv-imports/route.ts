import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { csvStageResponse } from '../../../../../contracts/csv.ts';
import { apiCall } from '../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../lib/api/error.ts';
import { getWebEnv } from '../../../../../lib/env.ts';
import { readCappedBytes } from '../../../../../lib/read-capped.ts';
import { assertSameOrigin } from '../../../../../lib/security.ts';

// Lead file upload (F7): any CSV or Excel file, up to 5 MiB, as raw bytes. Not a Server Action (those stop at 1 MiB).
// The api parses it and finds the columns. This route never logs the file.
export const dynamic = 'force-dynamic';

const MAX = 5 * 1024 * 1024;
const noStore = { 'cache-control': 'no-store' };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(request, getWebEnv().APP_URL);
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 403;
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status, headers: noStore });
  }
  const parsedId = z.uuid().safeParse((await context.params).projectId);
  if (!parsedId.success) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION',
          details: { issues: [{ path: 'projectId', code: 'invalid' }] },
        },
      },
      { status: 422, headers: noStore },
    );
  }
  const projectId = parsedId.data;
  const capped = await readCappedBytes(request, MAX);
  if (!capped.ok || capped.bytes.length > MAX) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', details: { reason: 'file_too_large' } } },
      { status: 422, headers: noStore },
    );
  }
  if (capped.bytes.length === 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', details: { reason: 'empty' } } },
      { status: 422, headers: noStore },
    );
  }
  try {
    // Raw bytes: the api tells CSV from Excel by the bytes themselves.
    const data = await apiCall(csvStageResponse, `/projects/${projectId}/csv-imports`, {
      method: 'POST',
      bytes: capped.bytes,
      timeoutMs: 28_000,
    });
    return NextResponse.json(data, { headers: noStore });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json(
        { error: { code: err.code, details: err.details } },
        { status: err.status, headers: noStore },
      );
    }
    return NextResponse.json({ error: { code: 'INTERNAL' } }, { status: 500, headers: noStore });
  }
}
