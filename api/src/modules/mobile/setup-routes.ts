import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { okResponse } from '../../contracts/auth.ts';
import {
  googleWebhookResponse,
  hubPlatform,
  leadFormsResponse,
  listChoicesResponse,
  saveChoicesRequest,
} from '../../contracts/hub.ts';
import { saveFormMappingRequest } from '../../contracts/leads.ts';
import type { ApiEnv } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { googleWebhookInfo, listConnectedForms } from '../integrations/google/index.ts';
import {
  adapterByPlatform,
  connectConfigOf,
  listChoices,
  saveChoices,
} from '../integrations/hub/index.ts';
import { saveFormMapping } from '../leads/index.ts';

// M16 S3: the account, the forms, the fields and the Google link and key. The phone twins of the web routes: the same
// services, actions, schemas and audit declarations.
const projectParams = z.object({ projectId: z.uuid() });
const platformParams = projectParams.extend({ platform: hubPlatform });
const manage = (projectId: string) => ({ action: 'integration.manage' as const, projectId });

export const mobileSetupRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  const cfg = connectConfigOf(env);

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/integrations/:platform/choices',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      action: ({ params }) => manage(params.projectId),
      response: listChoicesResponse,
    },
    async ({ params }) => listChoices(params.projectId, params.platform, cfg),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/projects/:projectId/integrations/:platform/choices',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      body: saveChoicesRequest,
      action: ({ params }) => manage(params.projectId),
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

  // The forms a client has connected, with the questions each has shown (the mapping step).
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/integrations/:platform/forms',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      action: ({ params }) => manage(params.projectId),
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

  // Google: the link and key to paste into each lead form. The key is a capability: this is where it is shown. The api
  // sends `no-store` with every answer that needs a session, and no key is logged.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/integrations/google/webhook',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      action: ({ params }) => manage(params.projectId),
      response: googleWebhookResponse,
    },
    async ({ params }) => googleWebhookInfo(params.projectId, cfg),
  );

  // F4a S2: which question fills which field. A form of another client project, or one that does not exist, is 404.
  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/lead-forms/:id/mapping',
      channel: 'mobile',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: saveFormMappingRequest,
      action: ({ body }) => manage(body.projectId),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => saveFormMapping(session, params.id, body),
  );
};
