import type { FastifyPluginAsync } from 'fastify';
import { eventsQuery, eventsResponse } from '../contracts/http.ts';
import { AppError } from '../lib/errors/index.ts';
import { defineRoute } from '../lib/http/route.ts';
import { hit, rateKey, rules } from '../lib/rate-limit/index.ts';
import { withSystem } from '../lib/tenant/index.ts';
import { listEvents } from '../modules/events/service.ts';

// Live updates (F14a). Any signed-in user; the rows they see are their own (RLS).
export const eventRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/events',
      access: 'session',
      action: 'self',
      query: eventsQuery,
      response: eventsResponse,
    },
    async ({ query, session }) => {
      const limit = await withSystem(null, (tx) =>
        hit(tx, rateKey('events', session.userId), rules.events),
      );
      if (!limit.allowed) {
        throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
      }
      return listEvents(session, query.since);
    },
  );
};
