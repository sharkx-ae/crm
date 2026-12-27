import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  connectionsQuery,
  connectionsResponse,
  disconnectResponse,
  hubPlatform,
  hubResponse,
} from '../../contracts/hub.ts';
import { waNumberDeleteCounts, waNumbersResponse } from '../../contracts/whatsapp.ts';
import type { ApiEnv } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import {
  configuredOf,
  connectConfigOf,
  disconnect,
  listConnections,
  listHub,
} from '../integrations/hub/index.ts';
import {
  deleteWhatsAppNumber,
  listWaNumbers,
  previewNumberDelete,
  waConfigOf,
} from '../whatsapp/index.ts';

// M16 S1: the phone twins of the web's integrations hub (F14b, L6, R4) and WhatsApp number routes (R7). The same
// services, actions, schemas and audit declarations: nothing here decides anything. The connect and sign-in routes of
// M16 S2 to S4 come later (they need expo-web-browser and M20).
const projectParams = z.object({ projectId: z.uuid() });
const platformParams = projectParams.extend({ platform: hubPlatform });
const numberParams = projectParams.extend({ numberId: z.uuid() });
const disconnectBody = z.object({ projectId: z.uuid() }).extend({ numberId: z.uuid().optional() });
const manage = (projectId: string) => ({ action: 'integration.manage' as const, projectId });

export const mobileIntegrationRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (
  app,
  { env },
) => {
  const cfg = connectConfigOf(env);
  const configured = configuredOf(cfg);
  const waCfg = waConfigOf(env);

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/integrations',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      action: ({ params }) => manage(params.projectId),
      response: hubResponse,
    },
    async ({ params, session }) => listHub(session, params.projectId, configured),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/connections',
      channel: 'mobile',
      access: 'session',
      query: connectionsQuery,
      action: 'agency.read',
      response: connectionsResponse,
    },
    async ({ query, session }) => listConnections(session, query.attention, configured),
  );

  // L6, R4: remove the stored access and the chosen forms; every lead already received stays. WhatsApp needs `numberId`.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/integrations/:platform/disconnect',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      body: disconnectBody,
      action: ({ params }) => manage(params.projectId),
      response: disconnectResponse,
      audit: 'one',
    },
    async ({ params, body, session, req }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      const log = { warn: (o: Record<string, unknown>, m: string) => req.log.warn(o, m) };
      return disconnect(session, params.projectId, params.platform, cfg, log, body.numberId);
    },
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/whatsapp/numbers',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      action: ({ params }) => manage(params.projectId),
      response: waNumbersResponse,
    },
    async ({ params, session }) => listWaNumbers(session, params.projectId, waCfg),
  );

  // R7 S2: what Delete would remove, for the confirmation. Staff only (the people go with the number).
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
      channel: 'mobile',
      access: 'session',
      params: numberParams,
      action: ({ params }) => ({ action: 'contact.delete' as const, projectId: params.projectId }),
      response: waNumberDeleteCounts,
    },
    async ({ params, session }) => previewNumberDelete(session, params.projectId, params.numberId),
  );

  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/m/v1/projects/:projectId/whatsapp/numbers/:numberId',
      channel: 'mobile',
      access: 'session',
      params: numberParams,
      action: ({ params }) => ({ action: 'contact.delete' as const, projectId: params.projectId }),
      response: waNumberDeleteCounts,
      audit: 'one',
    },
    async ({ params, session, req }) =>
      deleteWhatsAppNumber(session, params.projectId, params.numberId, cfg, {
        warn: (o, m) => req.log.warn(o, m),
      }),
  );
};
