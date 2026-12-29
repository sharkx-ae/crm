import { getWebEnv, iosTeamIdOf } from '../../../lib/env.ts';
import { OAUTH_PLATFORMS } from '../../../lib/oauth-cookie.ts';

// M20 S1: tells iPhone which addresses of this domain the phone app may take: the five return addresses of a platform
// sign-in and nothing else (never the callback or any page). No sign-in, no redirect; 404 until the Team ID is set.
// Both `applinks` and `webcredentials` until S0 shows which one the sign-in window needs.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const team = iosTeamIdOf(getWebEnv());
  if (!team) return new Response(null, { status: 404 });
  const app = `${team}.ae.sharkx.yancrm`;
  return Response.json({
    applinks: {
      details: [
        {
          appIDs: [app],
          components: OAUTH_PLATFORMS.map((p) => ({ '/': `/api/oauth/${p}/app` })),
        },
      ],
    },
    webcredentials: { apps: [app] },
  });
}
