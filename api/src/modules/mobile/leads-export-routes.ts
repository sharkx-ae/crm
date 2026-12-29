import type { FastifyPluginAsync } from 'fastify';
import { leadExportRequest, leadExportRows } from '../../contracts/leads.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { hit, type Rule, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { exportLeads } from '../leads/index.ts';

// M18 S2: the phone twin of the web's `POST /leads/export` (F4b S4). The same service, action, schemas, audit row and
// limit: the 20 exports in 15 minutes are one bucket per person, shared with the web. The phone builds the file itself
// from these rows. No business logic here.
/**
 * The pages after the first. The caller chooses the cursor on this route, so a made-up one must not be a way round the 20
 * exports: every later page is counted in a bucket of its own (M22-04). An export is at most five pages (10,000 rows, 2,000
 * a page), so 20 whole exports are 80 later pages; 200 leaves room for a retry or two.
 */
export const exportPageRule: Rule = { limit: 200, windowSec: 15 * 60 };

export const mobileLeadsExportRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/leads/export',
      channel: 'mobile',
      access: 'session',
      body: leadExportRequest,
      action: ({ body }) => ({ action: 'lead.export', projectId: body.projectId }),
      response: leadExportRows,
      audit: 'one',
    },
    async ({ body, session }) => {
      // An export start is charged to the 20 in 15 minutes (shared with the web); a later page to its own, larger bucket.
      const limit = await withSystem(null, (tx) =>
        body.cursor
          ? hit(tx, rateKey('leads_export_page', session.userId), exportPageRule)
          : hit(tx, rateKey('leads_export', session.userId), rules.leadsExport),
      );
      if (!limit.allowed) {
        throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
      }
      return exportLeads(session, body);
    },
  );
};
