import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  createProjectRequest,
  createProjectResponse,
  deleteProjectRequest,
  deleteProjectResponse,
  projectDetail,
  projectFaviconResponse,
  projectOptionsResponse,
  projectsHomeResponse,
  updateProjectBusinessTypeRequest,
  updateProjectDetailsRequest,
  updateProjectSettingsRequest,
  updateProjectWebsiteRequest,
} from '../../contracts/projects.ts';
import type { ApiEnv } from '../../lib/env.ts';
import { defineRoute } from '../../lib/http/route.ts';
import {
  createProject,
  updateProjectBusinessType,
  updateProjectDetails,
  updateProjectSettings,
  updateProjectWebsite,
} from './create.ts';
import { deleteProject } from './delete.ts';
import { projectsHome } from './home.ts';
import { getProjectDetail, getProjectFavicon, listProjectOptions } from './service.ts';

// F2a: the shell's project switcher and project context. F2b: clients home, create client, client settings.
export const projectRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (app, { env }) => {
  // Any signed-in user; the service limits a client user to its own project.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/options',
      access: 'session',
      action: 'self',
      response: projectOptionsResponse,
    },
    async ({ session }) => ({ options: await listProjectOptions(session) }),
  );

  // The path id is the project, so can() runs on it before any read; a foreign project is 404, never 403.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:id',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      action: ({ params }) => ({ action: 'project.read', projectId: params.id }),
      response: projectDetail,
    },
    async ({ params, session }) => getProjectDetail(session, params.id),
  );

  // Clients home (staff only). The totals ignore the search.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects',
      access: 'session',
      query: z.object({ q: z.string().trim().max(100).optional() }),
      action: 'agency.read',
      response: projectsHomeResponse,
    },
    async ({ query, session }) => projectsHome(session, query.q),
  );

  // Create a project (super admin). project.created always; user.invited only when a first user is given.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects',
      access: 'session',
      action: 'project.create',
      body: createProjectRequest,
      response: createProjectResponse,
      audit: { counts: [1, 2] },
    },
    async ({ body, session }) => createProject(session, body, { appUrl: env.APP_URL }),
  );

  // Time zone and business hours (staff). The body carries projectId so can() runs before the row is read.
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:id/settings',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: updateProjectSettingsRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectSettings(session, params.id, body),
  );

  // Edit a client's name, city and industry (staff).
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:id/details',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: updateProjectDetailsRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectDetails(session, params.id, body),
  );

  // R16: B2B or B2C (staff).
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:id/business-type',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: updateProjectBusinessTypeRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectBusinessType(session, params.id, body),
  );

  // R5: set, change or clear the client's website (staff). Waits for the icon read, at most 4 seconds.
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:id/website',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: updateProjectWebsiteRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectWebsite(session, params.id, body),
  );

  // R5: the stored icon, base64. The web BFF decodes it; the browser never calls the api.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:id/favicon',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      action: ({ params }) => ({ action: 'project.read', projectId: params.id }),
      response: projectFaviconResponse,
    },
    async ({ params, session }) => getProjectFavicon(session, params.id),
  );

  // R5 S2: delete a client and everything it owns, client users included (super admin). The audit history stays.
  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/projects/:id',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: deleteProjectRequest,
      action: ({ params }) => ({ action: 'project.delete', projectId: params.id }),
      response: deleteProjectResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => deleteProject(session, params.id, body),
  );
};
