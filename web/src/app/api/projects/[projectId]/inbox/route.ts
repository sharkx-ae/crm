import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError } from '../../../../../lib/api/error.ts';
import { isIssues, parsePoll, runPoll } from '../../../../../lib/inbox/bff.ts';
import { assertSameOrigin } from '../../../../../lib/security.ts';

// Inbox poll. Same-origin POST so the search term is not in the address. Nothing here sends a message.
export const dynamic = 'force-dynamic';

const noStore = { 'cache-control': 'no-store' };

function fail(status: number, code: string, details?: Record<string, unknown>): NextResponse {
  return NextResponse.json(
    { error: { code, ...(details ? { details } : {}) } },
    { status, headers: noStore },
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 403;
    return fail(status, 'FORBIDDEN');
  }
  const projectId = z.uuid().safeParse((await context.params).projectId);
  if (!projectId.success)
    return fail(422, 'VALIDATION', { issues: [{ path: 'projectId', code: 'invalid' }] });
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail(422, 'VALIDATION', { issues: [{ path: 'body', code: 'invalid' }] });
  }
  const body = parsePoll(raw);
  if (isIssues(body)) return fail(422, 'VALIDATION', { issues: body.issues });
  try {
    return NextResponse.json(await runPoll(projectId.data, body), { headers: noStore });
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.status, err.code, err.details);
    }
    return fail(500, 'INTERNAL');
  }
}
