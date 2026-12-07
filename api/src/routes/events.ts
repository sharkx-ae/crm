import type { FastifyPluginAsync } from 'fastify';
import { eventsQuery, eventsResponse } from '../contracts/http.ts';
import { defineRoute } from '../lib/http/route.ts';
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
    async ({ query, session }) => listEvents(session, query.since),
  );
};
