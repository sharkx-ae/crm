import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  projectDetail,
  updateProjectBusinessTypeRequest,
  updateProjectSettingsRequest,
  updateProjectWebsiteRequest,
} from '../../contracts/projects.ts';
import { qualificationResponse, saveQualificationRequest } from '../../contracts/qualification.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { getQualification, saveQualification } from '../leads/index.ts';
import {
  updateProjectBusinessType,
  updateProjectSettings,
  updateProjectWebsite,
} from '../projects/index.ts';

// M17 S2 and S4: lead qualification, client type, business hours and website. The phone twins of the web routes: the same services, actions, schemas and audit declarations.
const idParams = z.object({ id: z.uuid() });
const qualificationParams = z.object({ projectId: z.uuid() });

export const mobileProjectSettingsRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/qualification',
      channel: 'mobile',
      access: 'session',
      params: qualificationParams,
      action: ({ params }) => ({ action: 'qualification.manage', projectId: params.projectId }),
      response: qualificationResponse,
    },
    async ({ params, session }) => getQualification(session, params.projectId),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/projects/:projectId/qualification',
      channel: 'mobile',
      access: 'session',
      params: qualificationParams,
      body: saveQualificationRequest,
      action: ({ params }) => ({ action: 'qualification.manage', projectId: params.projectId }),
      response: qualificationResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (params.projectId !== body.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      const { projectId, ...settings } = body;
      return saveQualification(session, projectId, settings);
    },
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/m/v1/projects/:id/settings',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: updateProjectSettingsRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectSettings(session, params.id, body),
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/m/v1/projects/:id/business-type',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: updateProjectBusinessTypeRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectBusinessType(session, params.id, body),
  );

  // Like the web's: waits for the icon read, at most 4 seconds.
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/m/v1/projects/:id/website',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: updateProjectWebsiteRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectWebsite(session, params.id, body),
  );
};
