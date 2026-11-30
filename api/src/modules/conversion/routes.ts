import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  conversionEventsPage,
  conversionMappingParams,
  conversionMappingRow,
  conversionMappingsResponse,
  saveConversionMappingRequest,
  conversionEventsQuery,
  metaDatasetResponse,
  saveMetaDatasetRequest,
} from '../../contracts/conversion.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { saveMetaDataset } from './dataset.ts';
import { listConversionEvents } from './list.ts';
import { listMappings, saveMapping } from './mapping.ts';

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

  // F11b. The mapping table: what each lead status sends to Meta and to Google, and the switch.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/conversion/mappings',
      access: 'session',
      params,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: conversionMappingsResponse,
    },
    async ({ params: p, session }) => listMappings(session, p.projectId),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/projects/:projectId/conversion/mappings/:status',
      access: 'session',
      params: conversionMappingParams,
      body: saveConversionMappingRequest,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: conversionMappingRow,
      audit: 'one',
    },
    async ({ params: p, body, session }) => saveMapping(session, p.projectId, p.status, body),
  );
};
