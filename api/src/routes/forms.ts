import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { formAcceptResponse } from '../contracts/forms.ts';
import type { ApiEnv } from '../lib/env.ts';
import { defineRoute } from '../lib/http/route.ts';
import { acceptFormPost } from '../modules/integrations/website/service.ts';

const MAX_BODY = 32 * 1024;

// The snippet's server. `anon`: the internal token is required, so a direct call with a spoofed
// x-client-ip is a 404 before this handler. Rejections and successes both return `{ ok: true }`.
export const formRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string', bodyLimit: MAX_BODY },
    (_req, body, done) => done(null, typeof body === 'string' ? body : body.toString('utf8')),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/forms/:key',
      access: 'anon',
      params: z.object({ key: z.string().max(200) }),
      body: z.string().max(MAX_BODY),
      bodyLimit: MAX_BODY,
      response: formAcceptResponse,
      audit: 'none',
    },
    async ({ params, body, req }) =>
      acceptFormPost({
        key: params.key,
        origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
        ip: req.sx.ip,
        rawBody: body,
        appEnv: env.APP_ENV,
      }),
  );
};
