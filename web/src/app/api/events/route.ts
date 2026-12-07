import { type NextRequest, NextResponse } from 'next/server';
import { eventsQuery, eventsResponse } from '../../../contracts/http.ts';
import { apiCall } from '../../../lib/api/client.ts';
import { ApiError } from '../../../lib/api/error.ts';
import { getWebEnv } from '../../../lib/env.ts';
import { assertSameOrigin } from '../../../lib/security.ts';

// Live updates (F14a). Same-origin only. The browser never calls the api.
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request, getWebEnv().APP_URL);
    const since = request.nextUrl.searchParams.get('since') ?? undefined;
    const query = eventsQuery.parse({ since });
    const path = query.since ? `/events?since=${query.since}` : '/events';
    const data = await apiCall(eventsResponse, path);
    return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json({ error: { code: err.code } }, { status: err.status });
    }
    return NextResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 });
  }
}
