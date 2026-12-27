import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  createProjectRequest,
  createProjectResponse,
  projectDetail,
  projectFaviconResponse,
  projectsHomeResponse,
  updateProjectDetailsRequest,
} from '../../contracts/projects.ts';
import { defineRoute } from '../../lib/http/route.ts';
import {
  createProject,
  getProjectDetail,
  getProjectFavicon,
  projectsHome,
  updateProjectDetails,
} from '../projects/index.ts';

// M19. The phone twins of the client project routes: the same services, actions, schemas and audit
// (parity test). Deleting a client project or a manager stays on the web (decided 2026-12-27), so neither route is here.
const idParams = z.object({ id: z.uuid() });

export const mobileAdminRoutes: FastifyPluginAsync<{ appUrl: string }> = async (app, opts) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects',
      channel: 'mobile',
      access: 'session',
      query: z.object({ q: z.string().trim().max(100).optional() }),
      action: 'agency.read',
      response: projectsHomeResponse,
    },
    async ({ query, session }) => projectsHome(session, query.q),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:id/favicon',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      action: ({ params }) => ({ action: 'project.read', projectId: params.id }),
      response: projectFaviconResponse,
    },
    async ({ params, session }) => getProjectFavicon(session, params.id),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:id',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      action: ({ params }) => ({ action: 'project.read', projectId: params.id }),
      response: projectDetail,
    },
    async ({ params, session }) => getProjectDetail(session, params.id),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects',
      channel: 'mobile',
      access: 'session',
      action: 'project.create',
      body: createProjectRequest,
      response: createProjectResponse,
      audit: { counts: [1, 2] },
    },
    async ({ body, session }) => createProject(session, body, { appUrl: opts.appUrl }),
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/m/v1/projects/:id/details',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: updateProjectDetailsRequest,
      action: ({ body }) => ({ action: 'project.update', projectId: body.projectId }),
      response: projectDetail,
      audit: 'one',
    },
    async ({ params, body, session }) => updateProjectDetails(session, params.id, body),
  );
};
