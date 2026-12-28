import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { formSnippetResponse, saveOriginsRequest } from '../../contracts/forms.ts';
import {
  connectionsQuery,
  connectionsResponse,
  disconnectResponse,
  hubPlatform,
  hubResponse,
  startConnectResponse,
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
  startConnect,
} from '../integrations/hub/index.ts';
import { rotateKey, saveOrigins } from '../integrations/website/index.ts';
import {
  deleteWhatsAppNumber,
  listWaNumbers,
  previewNumberDelete,
  waConfigOf,
} from '../whatsapp/index.ts';
import { mobileSetupRoutes } from './setup-routes.ts';

// M16 S1: the phone twins of the web's integrations hub (F14b, L6, R4) and WhatsApp number routes (R7). The same
// services, actions, schemas and audit declarations: nothing here decides anything. Choosing the account, forms and
// fields and the Google key (M16 S3) are in setup-routes.ts. Signing in (M16 S2) comes later: it needs expo-web-browser and M20.
const projectParams = z.object({ projectId: z.uuid() });
const platformParams = projectParams.extend({ platform: hubPlatform });
const numberParams = projectParams.extend({ numberId: z.uuid() });
const disconnectBody = z.object({ projectId: z.uuid() }).extend({ numberId: z.uuid().optional() });
const startBody = z.object({ projectId: z.uuid() });
// What the phone can start today: the website form and the CSV import (M16 S4, M18 S3). The sign-in connectors (Meta,
// Google, TikTok, LinkedIn, Snapchat) wait for M16 S2 and M20, so the phone refuses them until those are approved.
const PHONE_CONNECTABLE: readonly string[] = ['website', 'csv'];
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

  // F14b: start a connector. On the phone only the website form and the CSV import (see PHONE_CONNECTABLE).
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/integrations/:platform/connect',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      body: startBody,
      action: ({ params }) => manage(params.projectId),
      response: startConnectResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      if (!PHONE_CONNECTABLE.includes(params.platform)) {
        throw new AppError('VALIDATION', { details: { reason: 'phone' } });
      }
      return startConnect(session, params.projectId, params.platform, configured, cfg);
    },
  );

  // F7: the site addresses that may send the form.
  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/projects/:projectId/forms/origins',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      body: saveOriginsRequest,
      action: ({ params }) => manage(params.projectId),
      response: formSnippetResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return saveOrigins(session, params.projectId, body.origins, env.APP_ENV);
    },
  );

  // F7: a new form key; the script on the site stops working until it is replaced.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/forms/rotate',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      body: startBody,
      action: ({ params }) => manage(params.projectId),
      response: formSnippetResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return rotateKey(session, params.projectId);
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
  await app.register(mobileSetupRoutes, { env }); // M16 S3
};
