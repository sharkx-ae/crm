import { type NextRequest, NextResponse } from 'next/server';
import { tourProgressInput, tourState } from '../../../../../contracts/tour.ts';
import { apiCall } from '../../../../../lib/api/client.ts';
import { ApiError } from '../../../../../lib/api/error.ts';
import { getWebEnv } from '../../../../../lib/env.ts';
import { assertSameOrigin } from '../../../../../lib/security.ts';

// Last-step flush when the tab closes (`pagehide` + `keepalive`). Same-origin only. The browser never calls the api.
export const dynamic = 'force-dynamic';

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ tourId: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(request, getWebEnv().APP_URL);
    const { tourId } = await context.params;
    const body = tourProgressInput.parse(await request.json());
    const data = await apiCall(tourState, `/me/tours/${encodeURIComponent(tourId)}`, {
      method: 'PUT',
      body,
    });
    return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json(
        { error: { code: err.code } },
        { status: err.status, headers: { 'cache-control': 'no-store' } },
      );
    }
    // A body that is not JSON or fails the contract is the caller's mistake, not a server fault.
    if (err instanceof Error && (err.name === 'ZodError' || err.name === 'SyntaxError')) {
      return NextResponse.json(
        { error: { code: 'VALIDATION' } },
        { status: 422, headers: { 'cache-control': 'no-store' } },
      );
    }
    return NextResponse.json(
      { error: { code: 'INTERNAL' } },
      { status: 500, headers: { 'cache-control': 'no-store' } },
    );
  }
}
