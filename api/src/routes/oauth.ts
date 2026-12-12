import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { oauthCompleteRequest, oauthCompleteResponse } from '../contracts/hub.ts';
import type { ApiEnv } from '../lib/env.ts';
import { AppError } from '../lib/errors/index.ts';
import { defineRoute } from '../lib/http/route.ts';
import { hit, rateKey, rules } from '../lib/rate-limit/index.ts';
import { withSystem } from '../lib/tenant/index.ts';
import { connectConfigOf } from '../modules/integrations/connect/config.ts';
import { adapterByPlatform, oauthPlatforms } from '../modules/integrations/hub/registry.ts';

// F5/F6: the second half of the OAuth round trip, for every adapter with an `oauth` slot (F9a). Facebook and Google send the browser to the WEB app, whose route
// checks the browser's own cookie (set when this person pressed Connect) and forwards code + state here with the
// person's session. Trusted here: a state this server signed (HMAC, 10 minutes) that names this same signed-in user
// and a project they may manage. A failure is a `reason`, never a thrown detail; nothing is stored. The code and state
// are never logged. Audit rows (`integration.connected` / `reconnected`) are written by the adapter on success only.
const params = z.object({ platform: z.enum(oauthPlatforms) });

export const oauthRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  const cfg = connectConfigOf(env);
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/oauth/:platform/complete',
      access: 'session',
      action: 'self', // the adapter checks integration.manage on the project named by the signed state
      params,
      body: oauthCompleteRequest,
      response: oauthCompleteResponse,
      audit: 'none',
    },
    async ({ params: p, body, session, req }) => {
      const limit = await withSystem(null, (tx) =>
        hit(tx, rateKey('oauth_complete', session.userId), rules.oauthComplete),
      );
      if (!limit.allowed) {
        throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
      }
      const log = { warn: (o: Record<string, unknown>, m: string) => req.log.warn(o, m) };
      const oauth = adapterByPlatform.get(p.platform)?.oauth;
      if (!oauth) throw new AppError('NOT_FOUND');
      return oauth.callback(cfg, session, body, log);
    },
  );
};
