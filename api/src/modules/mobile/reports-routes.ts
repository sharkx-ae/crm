import type { FastifyPluginAsync } from 'fastify';
import { reportsBreakdown, reportsQuery } from '../../contracts/reports.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { getBreakdown, limitReports } from '../reports/index.ts';

// M18 S1: the phone twin of the web's `GET /reports/breakdown` (F13b, R14). The same service, action, schemas and
// limit (one bucket per person, so web and phone share the 60 a minute with the Overview). The service decides what
// each role may see: a client user's answer has no `byOwner`. No business logic here.
export const mobileReportRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/reports/breakdown',
      channel: 'mobile',
      access: 'session',
      query: reportsQuery,
      action: ({ query }) => ({ action: 'report.read', projectId: query.projectId }),
      response: reportsBreakdown,
    },
    async ({ query, session }) => {
      await limitReports(session.userId);
      return getBreakdown(session, query.projectId, query.range, new Date(), {
        from: query.from,
        to: query.to,
        source: query.source,
        status: query.status,
        campaign: query.campaign,
      });
    },
  );
};
