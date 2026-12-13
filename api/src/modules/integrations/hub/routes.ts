import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { okResponse } from '../../../contracts/auth.ts';
import {
  connectionsQuery,
  connectionsResponse,
  disconnectResponse,
  googleWebhookResponse,
  hubPlatform,
  hubResponse,
  leadFormsResponse,
  listChoicesResponse,
  saveChoicesRequest,
  startConnectResponse,
} from '../../../contracts/hub.ts';
import type { ApiEnv } from '../../../lib/env.ts';
import { AppError } from '../../../lib/errors/index.ts';
import { defineRoute } from '../../../lib/http/route.ts';
import { connectConfigOf } from '../connect/config.ts';
import { googleWebhookInfo, listConnectedForms } from '../google/service.ts';
import { adapterByPlatform } from './registry.ts';
import {
  disconnect,
  listChoices,
  listConnections,
  listHub,
  saveChoices,
  startConnect,
} from './service.ts';

const projectParams = z.object({ projectId: z.uuid() });
const platformParams = projectParams.extend({ platform: hubPlatform });
const startBody = z.object({ projectId: z.uuid() });
const disconnectBody = startBody.extend({ numberId: z.uuid().optional() });

export const hubRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  const cfg = connectConfigOf(env);
  const meta = {
    meta: !!cfg.meta && !!cfg.ring,
    google: !!cfg.google && !!cfg.ring,
    tiktok: !!cfg.tiktok && !!cfg.ring,
    linkedin: !!cfg.linkedin && !!cfg.ring,
    snapchat: !!cfg.snapchat && !!cfg.ring,
  };

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/integrations',
      access: 'session',
      params: projectParams,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: hubResponse,
    },
    async ({ params, session }) => listHub(session, params.projectId, meta),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/connections',
      access: 'session',
      query: connectionsQuery,
      action: 'agency.read',
      response: connectionsResponse,
    },
    async ({ query, session }) => listConnections(session, query.attention, meta),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/integrations/:platform/connect',
      access: 'session',
      params: platformParams,
      body: startBody,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: startConnectResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return startConnect(session, params.projectId, params.platform, meta, cfg);
    },
  );

  // L6: remove the stored access and the chosen forms; every lead already received stays.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/integrations/:platform/disconnect',
      access: 'session',
      params: platformParams,
      body: disconnectBody,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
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
      url: '/projects/:projectId/integrations/:platform/choices',
      access: 'session',
      params: platformParams,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: listChoicesResponse,
    },
    async ({ params }) => listChoices(params.projectId, params.platform, cfg),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/projects/:projectId/integrations/:platform/choices',
      access: 'session',
      params: platformParams,
      body: saveChoicesRequest,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      await saveChoices(session, params.projectId, params.platform, body.ids, cfg);
      return { ok: true as const };
    },
  );

  // The forms a client has connected, with the questions each has shown (the wizard's mapping step).
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/integrations/:platform/forms',
      access: 'session',
      params: platformParams,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: leadFormsResponse,
    },
    async ({ params, session }) => {
      // Every adapter with a sign-in step keeps connected forms (Meta, Google, TikTok).
      if (!adapterByPlatform.get(params.platform)?.oauth) {
        throw new AppError('VALIDATION', { details: { reason: 'platform' } });
      }
      return listConnectedForms(session, params.projectId, params.platform);
    },
  );

  // Google: the one webhook URL and key to paste into each lead form. The key is a capability: this is where it is shown.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/integrations/google/webhook',
      access: 'session',
      params: projectParams,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: googleWebhookResponse,
    },
    async ({ params }) => googleWebhookInfo(params.projectId, cfg),
  );
};
