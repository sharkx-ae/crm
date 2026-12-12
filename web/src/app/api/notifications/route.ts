import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { notificationsResponse } from '../../../contracts/notifications.ts';
import { apiCall } from '../../../lib/api/client.ts';
import { ApiError } from '../../../lib/api/error.ts';
import { getWebEnv } from '../../../lib/env.ts';
import { assertSameOrigin } from '../../../lib/security.ts';

// Bell poll (F14b). Same-origin only. The browser never calls the api, and this is not /api/events.
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request, getWebEnv().APP_URL);
    const projectId = request.nextUrl.searchParams.get('projectId') ?? undefined;
    const query = z.object({ projectId: z.uuid().optional() }).parse({ projectId });
    const path = query.projectId ? `/notifications?projectId=${query.projectId}` : '/notifications';
    const data = await apiCall(notificationsResponse, path);
    return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json(
        { error: { code: err.code } },
        { status: err.status, headers: { 'cache-control': 'no-store' } },
      );
    }
    return NextResponse.json(
      { error: { code: 'INTERNAL' } },
      { status: 500, headers: { 'cache-control': 'no-store' } },
    );
  }
}
