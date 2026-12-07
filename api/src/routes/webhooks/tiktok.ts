import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { type ApiEnv, tiktokEnvOf } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { hit, peek, type Rule, rateKey } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import {
  acceptTiktokWebhook,
  SIGNATURE_HEADER,
} from '../../modules/integrations/tiktok/webhook.ts';

// F9a: TikTok's lead webhook. Order (house rule): read the raw body → verify the signature → store the raw event → queue →
// 200. A bad or missing signature is a 401 and nothing is stored. Answers 404 while the TikTok app credentials are unset.
// Only rejected requests are counted, per address (the same limiter as Google's). The row's project stays null: the
// processor routes by form id, as Meta does.
const MAX_BODY = 1024 * 1024;
const BAD_REQUESTS: Rule = { limit: 20, windowSec: 10 * 60 };
const badSignature = (ip: string) => rateKey('webhook-tiktok-rejected', ip);

type Deps = { env: ApiEnv; enqueue?: typeof defaultEnqueue };

export const tiktokWebhookRoutes: FastifyPluginAsync<Deps> = async (app, { env, enqueue }) => {
  const send = enqueue ?? defaultEnqueue;
  const tiktok = tiktokEnvOf(env);

  // Its own (encapsulated) plugin: the raw-buffer parser applies to this route only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer', bodyLimit: MAX_BODY },
    (_req, body, done) => done(null, body),
  );

  app.addHook('onRequest', async (req) => {
    if (!tiktok) return;
    const r = await withSystem(null, (tx) => peek(tx, badSignature(req.sx.ip), BAD_REQUESTS));
    if (!r.allowed) throw new AppError('RATE_LIMITED', { retryAfterSec: r.retryAfterSec });
  });

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/webhooks/tiktok',
      access: 'public',
      body: z.unknown(), // the raw Buffer from the parser above; checked after the signature, not before
      response: z.object({}),
      audit: 'none',
    },
    async ({ body, req }) => {
      if (!tiktok) throw new AppError('NOT_FOUND');
      const raw = Buffer.isBuffer(body) ? body : null;
      const header = req.headers[SIGNATURE_HEADER];
      const accepted = raw
        ? await acceptTiktokWebhook(raw, typeof header === 'string' ? header : undefined, tiktok)
        : null;
      if (!accepted) {
        try {
          await withSystem(null, (tx) => hit(tx, badSignature(req.sx.ip), BAD_REQUESTS));
        } catch {
          // the rejection must still be answered if the counter is unavailable
        }
        throw new AppError('UNAUTHENTICATED');
      }
      // A duplicate already processed is not queued again; a queue failure answers 500 so TikTok retries.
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
