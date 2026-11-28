import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { ApiEnv } from '../lib/env.ts';
import { defineRoute } from '../lib/http/route.ts';
import { connectConfigOf } from '../modules/integrations/connect/config.ts';
import { googleCallback } from '../modules/integrations/google/service.ts';
import { metaCallback } from '../modules/integrations/meta/service.ts';

// F5/F6: where Facebook and Google send the browser back. Public by nature: the only thing trusted here is `state`,
// which this server signed (HMAC, 10 minutes). The answer is always a redirect to the web app; a failure is
// `?error=<reason>` and nothing is stored. The code and state are never logged.
const params = z.object({ platform: z.enum(['meta', 'google']) });
const query = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(2048).optional(),
  error: z.string().max(200).optional(),
});

export const oauthRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  const cfg = connectConfigOf(env);
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/oauth/:platform/callback',
      access: 'public',
      params,
      query,
      response: z.unknown(),
    },
    async ({ params: p, query: q, reply, req }) => {
      const log = { warn: (o: Record<string, unknown>, m: string) => req.log.warn(o, m) };
      const to =
        p.platform === 'meta' ? await metaCallback(cfg, q, log) : await googleCallback(cfg, q, log);
      return reply.redirect(to);
    },
  );
};
