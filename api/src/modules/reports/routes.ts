import type { FastifyPluginAsync } from 'fastify';
import { projectScope } from '../../contracts/leads.ts';
import { overviewResponse, reportsBreakdown, reportsQuery } from '../../contracts/reports.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { getBreakdown } from './breakdown.ts';
import { getOverview } from './overview.ts';

export async function limitReports(userId: string): Promise<void> {
  const limit = await withSystem(null, (tx) => hit(tx, rateKey('reports', userId), rules.reports));
  if (!limit.allowed) throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
}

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
    async ({ query, session }) => {
      await limitReports(session.userId);
      return getOverview(session, query.projectId);
    },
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
