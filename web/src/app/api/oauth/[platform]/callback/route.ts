import { cookies } from 'next/headers';
import { type NextRequest, NextResponse } from 'next/server';
import { oauthCompleteResponse } from '../../../../../contracts/hub.ts';
import { apiCall } from '../../../../../lib/api/client.ts';
import { getWebEnv } from '../../../../../lib/env.ts';
import { OAUTH_COOKIE, oauthPlatform, projectOfState } from '../../../../../lib/oauth-cookie.ts';

// F5/F6: where Facebook, Google and TikTok send the browser back. Two checks happen here that the api cannot make: the browser
// must hold the cookie set when this same person pressed Connect (so a link sent to someone else completes nothing),
// and the request carries their session (the api compares it with the signed state). The code and state are never
// logged. The answer is always a redirect.
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> },
): Promise<NextResponse> {
  const base = getWebEnv().APP_URL;
  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, base));
    res.headers.set('cache-control', 'private, no-store');
    res.headers.set('referrer-policy', 'no-referrer');
    return res;
  };
  const platform = oauthPlatform((await context.params).platform);
  if (!platform) return go('/clients?error=denied');

  const jar = await cookies();
  const cookie = jar.get(OAUTH_COOKIE(platform))?.value;

  const q = request.nextUrl.searchParams;
  const state = q.get('state') ?? undefined;
  // TikTok names its authorization code `auth_code`; the others say `code`. The api only knows `code`.
  const code = q.get('code') ?? q.get('auth_code') ?? undefined;
  if (!cookie || !state || cookie !== state) {
    // Not the sign-in this browser last started: an old tab, a second tab that started a newer one, a link that
    // sat past its 10 minutes, or one forwarded to someone else. Nothing is completed. The cookie is left alone when it
    // belongs to a newer sign-in (it is still good for that tab). The person is told it expired, on their client's page
    // when the state names one (that page checks their access), never "cancelled".
    const project = projectOfState(state ?? cookie);
    return go(
      project ? `/p/${project}/integrations?error=signin_expired` : '/clients?error=denied',
    );
  }
  jar.delete({ name: OAUTH_COOKIE(platform), path: '/api/oauth' }); // one use

  try {
    const res = await apiCall(oauthCompleteResponse, `/oauth/${platform}/complete`, {
      method: 'POST',
      body: {
        state,
        ...(code ? { code } : {}),
        ...(q.get('error') ? { error: (q.get('error') as string).slice(0, 200) } : {}),
      },
    });
    if (!res.projectId) return go('/clients?error=denied');
    const back = new URLSearchParams(
      res.connected ? { connected: platform } : { error: res.reason ?? 'denied' },
    );
    return go(`/p/${res.projectId}/integrations?${back.toString()}`);
  } catch {
    return go('/clients?error=denied');
  }
}
