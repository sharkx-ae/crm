import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { ApiEnv } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { hit, peek, type Rule, rateKey } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { acceptGoogleWebhook } from '../../modules/integrations/google/service.ts';

// F6 / F6.2: Google's lead form webhook. Order (house rule): read the raw body → verify the key → store the raw event →
// queue → 200. A wrong or missing key is a 401 and nothing is stored. Only rejected requests are counted, per address.
const MAX_BODY = 1024 * 1024;
const BAD_REQUESTS: Rule = { limit: 20, windowSec: 10 * 60 };
const badKey = (ip: string) => rateKey('webhook-google-rejected', ip);

type Deps = { env: ApiEnv; enqueue?: typeof defaultEnqueue };

export const googleWebhookRoutes: FastifyPluginAsync<Deps> = async (app, { env, enqueue }) => {
  const send = enqueue ?? defaultEnqueue;
  const on = !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET;

  // Its own (encapsulated) plugin: the raw-buffer parser applies to this route only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer', bodyLimit: MAX_BODY },
    (_req, body, done) => done(null, body),
  );

  app.addHook('onRequest', async (req) => {
    if (!on) return;
    const r = await withSystem(null, (tx) => peek(tx, badKey(req.sx.ip), BAD_REQUESTS));
    if (!r.allowed) throw new AppError('RATE_LIMITED', { retryAfterSec: r.retryAfterSec });
  });

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/webhooks/google',
      access: 'public',
      body: z.unknown(), // the raw Buffer from the parser above; checked after the key, not before
      response: z.object({}),
      audit: 'none',
    },
    async ({ body, req }) => {
      if (!on) throw new AppError('NOT_FOUND');
      const raw = Buffer.isBuffer(body) ? body : null;
      const accepted = raw ? await acceptGoogleWebhook(raw) : null;
      if (!accepted) {
        try {
          await withSystem(null, (tx) => hit(tx, badKey(req.sx.ip), BAD_REQUESTS));
        } catch {
          // the rejection must still be answered if the counter is unavailable
        }
        throw new AppError('UNAUTHENTICATED');
      }
      // A duplicate already processed is not queued again; a queue failure answers 500 so Google retries.
      if (!accepted.duplicate || !accepted.processed) {
        await send(
          'webhook.process',
          { webhookEventId: accepted.id },
          { singletonKey: accepted.id },
        );
      }
      return {};
    },
  );
};
