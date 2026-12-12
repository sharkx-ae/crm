import type { FastifyPluginAsync } from 'fastify';
import { projectScope } from '../../contracts/leads.ts';
import { overviewResponse, reportsBreakdown, reportsQuery } from '../../contracts/reports.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { getBreakdown } from './breakdown.ts';
import { getOverview } from './overview.ts';

// F13a. Every role reads its own client's Overview (report.read); the service picks the staff or client shape.
export const reportRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/reports/overview',
      access: 'session',
      query: projectScope,
      action: ({ query }) => ({ action: 'report.read', projectId: query.projectId }),
      response: overviewResponse,
    },
    async ({ query, session }) => getOverview(session, query.projectId),
  );

  // F13b. Same permission as the Overview. `range` defaults to 30; anything else is a validation error.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/reports/breakdown',
      access: 'session',
      query: reportsQuery,
      action: ({ query }) => ({ action: 'report.read', projectId: query.projectId }),
      response: reportsBreakdown,
    },
    async ({ query, session }) => getBreakdown(session, query.projectId, query.range, new Date(), {
        from: query.from,
        to: query.to,
        source: query.source,
        status: query.status,
        campaign: query.campaign,
      }),
  );
};
