import { type NextRequest, NextResponse } from 'next/server';
import { csvStageResponse } from '../../../../../contracts/csv.ts';
import { apiCall } from '../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../lib/api/error.ts';
import { getWebEnv } from '../../../../../lib/env.ts';
import { readCapped } from '../../../../../lib/read-capped.ts';
import { assertSameOrigin } from '../../../../../lib/security.ts';

// CSV upload (F7). The file is text, up to 5 MiB, and is not a Server Action (those stop at 1 MiB).
// The api parses it. This route never logs the file.
export const dynamic = 'force-dynamic';

const MAX = 5 * 1024 * 1024;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(request, getWebEnv().APP_URL);
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 403;
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status });
  }
  const { projectId } = await context.params;
  const capped = await readCapped(request, MAX);
  const raw = capped.ok ? capped.text : '';
  if (!capped.ok || raw.length === 0 || raw.length > MAX) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', details: { reason: 'file_too_large' } } },
      { status: 422 },
    );
  }
  try {
    const data = await apiCall(csvStageResponse, `/projects/${projectId}/csv-imports`, {
      method: 'POST',
      text: raw,
    });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json(
        { error: { code: err.code, details: err.details } },
        { status: err.status },
      );
    }
    return NextResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 });
  }
}
