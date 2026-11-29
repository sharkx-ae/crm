import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  conversionEventsPage,
  conversionEventsQuery,
  metaDatasetResponse,
  saveMetaDatasetRequest,
} from '../../contracts/conversion.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { saveMetaDataset } from './dataset.ts';
import { listConversionEvents } from './list.ts';

// F11a. Staff only: `conversion.manage` on every route (a client gets 404 for its own project, 404 for others).
const params = z.object({ projectId: z.uuid() });

export const conversionRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/conversion-events',
      access: 'session',
      params,
      query: conversionEventsQuery,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: conversionEventsPage,
    },
    async ({ params: p, query, session }) => listConversionEvents(session, p.projectId, query),
  );

  // The Meta dataset id and its access token (write-only). The settings form that calls this is F11b.
  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/projects/:projectId/conversion/meta-dataset',
      access: 'session',
      params,
      body: saveMetaDatasetRequest,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: metaDatasetResponse,
      audit: 'one',
    },
    async ({ params: p, body, session }) => saveMetaDataset(session, p.projectId, body),
  );
};
