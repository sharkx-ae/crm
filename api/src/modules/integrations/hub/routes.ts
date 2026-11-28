import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { okResponse } from '../../../contracts/auth.ts';
import {
  connectionsQuery,
  connectionsResponse,
  hubPlatform,
  hubResponse,
  listChoicesResponse,
  saveChoicesRequest,
  startConnectResponse,
} from '../../../contracts/hub.ts';
import { type ApiEnv, metaEnvOf } from '../../../lib/env.ts';
import { AppError } from '../../../lib/errors/index.ts';
import { defineRoute } from '../../../lib/http/route.ts';
import { listChoices, listConnections, listHub, saveChoices, startConnect } from './service.ts';

const projectParams = z.object({ projectId: z.uuid() });
const platformParams = projectParams.extend({ platform: hubPlatform });
const startBody = z.object({ projectId: z.uuid() });

export const hubRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  const meta = metaEnvOf(env) !== null;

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
      return startConnect(session, params.projectId, params.platform, meta);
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
    async () => listChoices(),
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
    async () => saveChoices(),
  );
};
