import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  inviteRequest,
  listUsersQuery,
  listUsersResponse,
  okResponse,
  setUserStatusRequest,
  userSummary,
} from '../../contracts/auth.ts';
import { resetTourParams } from '../../contracts/tour.ts';
import { defineRoute } from '../../lib/http/route.ts';
import {
  deleteClientUser,
  inviteUser,
  listUsers,
  resendInvite,
  setUserStatus,
} from '../auth/index.ts';
import { resetTour } from '../tour/index.ts';

// M17 S1 and M19 S2: client users and the team. The phone twins of the web routes: the same services, actions, schemas
// and audit declarations (parity test), so the invite limits are the web's too. Deleting a manager stays on the web
// (decided 2026-12-27), so DELETE /users/:id has no twin.
const idParams = z.object({ id: z.uuid() });

export const mobileUsersRoutes: FastifyPluginAsync<{ appUrl: string }> = async (app, opts) => {
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/users/invite',
      channel: 'mobile',
      access: 'session',
      body: inviteRequest,
      action: ({ body }) =>
        body.kind === 'manager'
          ? { action: 'user.manage' }
          : { action: 'clientuser.manage', projectId: body.projectId },
      response: userSummary,
      audit: 'one',
    },
    async ({ body, session }) => inviteUser(session, body, { appUrl: opts.appUrl }),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/users',
      channel: 'mobile',
      access: 'session',
      query: listUsersQuery,
      action: ({ query }) =>
        query.kind === 'manager'
          ? { action: 'user.manage' }
          : { action: 'clientuser.manage', projectId: query.projectId },
      response: listUsersResponse,
    },
    async ({ query, session }) => ({ users: await listUsers(session, query) }),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/users/:id/status',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: setUserStatusRequest,
      action: 'clientuser.manage',
      response: userSummary,
      audit: 'one',
    },
    async ({ params, body, session }) =>
      setUserStatus(session, params.id, body.status, { projectId: body.projectId }),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/users/:id/invite',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      action: 'clientuser.manage',
      response: userSummary,
      audit: 'one',
    },
    async ({ params, session }) => resendInvite(session, params.id, { appUrl: opts.appUrl }),
  );

  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/m/v1/projects/:projectId/client-users/:id',
      channel: 'mobile',
      access: 'session',
      params: z.object({ projectId: z.uuid(), id: z.uuid() }),
      action: ({ params }) => ({ action: 'clientuser.manage', projectId: params.projectId }),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, session }) => deleteClientUser(session, params.projectId, params.id),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/users/:userId/tours/:tourId/reset',
      channel: 'mobile',
      access: 'session',
      action: 'tour.reset',
      params: resetTourParams,
      response: okResponse,
      audit: 'one',
    },
    async ({ params, session }) => resetTour(session, params.userId, params.tourId),
  );
};
