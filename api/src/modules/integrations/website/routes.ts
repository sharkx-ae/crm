import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { formSnippetResponse, saveOriginsRequest } from '../../../contracts/forms.ts';
import type { ApiEnv } from '../../../lib/env.ts';
import { AppError } from '../../../lib/errors/index.ts';
import { defineRoute } from '../../../lib/http/route.ts';
import { rotateKey, saveOrigins } from './service.ts';

const params = z.object({ projectId: z.uuid() });

export const websiteRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/projects/:projectId/forms/origins',
      access: 'session',
      params,
      body: saveOriginsRequest,
      action: ({ params: p }) => ({ action: 'integration.manage', projectId: p.projectId }),
      response: formSnippetResponse,
      audit: 'one',
    },
    async ({ params: p, body, session }) => {
      if (body.projectId !== p.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return saveOrigins(session, p.projectId, body.origins, env.APP_ENV);
    },
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/forms/rotate',
      access: 'session',
      params,
      body: z.object({ projectId: z.uuid() }),
      action: ({ params: p }) => ({ action: 'integration.manage', projectId: p.projectId }),
      response: formSnippetResponse,
      audit: 'one',
    },
    async ({ params: p, body, session }) => {
      if (body.projectId !== p.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return rotateKey(session, p.projectId);
    },
  );
};
