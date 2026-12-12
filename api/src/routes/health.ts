import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import pkg from '../../package.json' with { type: 'json' };
import { healthResponse } from '../contracts/index.ts';
import { pingDb } from '../db/index.ts';
import type { ApiEnv } from '../lib/env.ts';
import { defineRoute } from '../lib/http/route.ts';
import { queueHealth } from '../lib/queue/index.ts';

// Public health response (F15e-10 / R1-10): omit commit and appEnv from the unauthenticated body.
const response = healthResponse.extend({
  time: z.string(),
});

// Railway healthcheck for the api service. Shape: HealthResponse (contracts/http.ts). No secrets or PII.
// O(1) hot path (F15g-03): only checks DB ping + pg-boss health; no per-project loops or table scans.
// The status follows the database only: a queue problem is reported, but must not make Railway restart the api.
export const healthRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app) => {
  defineRoute(
    app,
    { method: 'GET', url: '/health', access: 'public', response },
    async ({ reply }) => {
      const [db, queue] = await Promise.all([pingDb(), queueHealth()]);
      const ok = db === 'ok';
      reply.header('cache-control', 'no-store');
      reply.code(ok ? 200 : 503);
      return {
        status: ok ? ('ok' as const) : ('error' as const),
        service: 'api',
        version: pkg.version,
        checks: { db, queue, integrations: {} },
        lastWebhookAt: null,
        time: new Date().toISOString(),
      };
    },
  );
};
