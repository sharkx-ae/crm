import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseKeyring } from '../../lib/crypto/index.ts';
import { type ApiEnv, snapchatEnvOf } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { hit, peek, type Rule, rateKey } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import {
  acceptSnapchatWebhook,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
} from '../../modules/integrations/snapchat/webhook.ts';

// F9b: Snapchat's lead webhook. Order (house rule): read the raw body → verify the signature → store the raw event →
// queue → 200. A bad or missing signature is a 401 and nothing is stored. Answers 404 while the Snapchat app
// credentials are unset. Only rejected requests are counted, per address (the same limiter as TikTok and Google).
// The row's project stays null: the processor routes by form id.
const MAX_BODY = 1024 * 1024;
const BAD_REQUESTS: Rule = { limit: 20, windowSec: 10 * 60 };
const badSignature = (ip: string) => rateKey('webhook-snapchat-rejected', ip);

type Deps = { env: ApiEnv; enqueue?: typeof defaultEnqueue };

export const snapchatWebhookRoutes: FastifyPluginAsync<Deps> = async (app, { env, enqueue }) => {
  const send = enqueue ?? defaultEnqueue;
  const snapchat = snapchatEnvOf(env);
  const ring = env.TOKEN_ENC_KEY ? parseKeyring(env.TOKEN_ENC_KEY, env.TOKEN_ENC_KEYS_OLD) : null;

  // Its own (encapsulated) plugin: the raw-buffer parser applies to this route only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer', bodyLimit: MAX_BODY },
    (_req, body, done) => done(null, body),
  );

  app.addHook('onRequest', async (req) => {
    if (!snapchat) return;
    const r = await withSystem(null, (tx) => peek(tx, badSignature(req.sx.ip), BAD_REQUESTS));
    if (!r.allowed) throw new AppError('RATE_LIMITED', { retryAfterSec: r.retryAfterSec });
  });

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/webhooks/snapchat',
      access: 'public',
      body: z.unknown(), // the raw Buffer from the parser above; checked after the signature, not before
      response: z.object({}),
      audit: 'none',
    },
    async ({ body, req }) => {
      if (!snapchat) throw new AppError('NOT_FOUND');
      if (!ring) throw new AppError('INTERNAL');
      const raw = Buffer.isBuffer(body) ? body : null;
      const signature = req.headers[SIGNATURE_HEADER];
      const timestamp = req.headers[TIMESTAMP_HEADER];
      const accepted = raw
        ? await acceptSnapchatWebhook(
            raw,
            typeof signature === 'string' ? signature : undefined,
            typeof timestamp === 'string' ? timestamp : undefined,
            ring,
          )
        : null;
      if (!accepted) {
        try {
          await withSystem(null, (tx) => hit(tx, badSignature(req.sx.ip), BAD_REQUESTS));
        } catch {
          // the rejection must still be answered if the counter is unavailable
        }
        throw new AppError('UNAUTHENTICATED');
      }
      // A duplicate already processed is not queued again; a queue failure answers 500 so Snap retries.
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
