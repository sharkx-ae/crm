import type { FastifyPluginAsync } from 'fastify';
import { leadExportRequest, leadExportRows } from '../../contracts/leads.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { exportLeads } from '../leads/index.ts';

// M18 S2: the phone twin of the web's `POST /leads/export` (F4b S4). The same service, action, schemas, audit row and
// limit: the 20 exports in 15 minutes are one bucket per person, shared with the web. The phone builds the file itself
// from these rows. No business logic here.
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
      // Charge once per export initiation, not per keyset continuation chunk.
      if (!body.cursor) {
        const limit = await withSystem(null, (tx) =>
          hit(tx, rateKey('leads_export', session.userId), rules.leadsExport),
        );
        if (!limit.allowed) {
          throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
        }
      }
      return exportLeads(session, body);
    },
  );
};
