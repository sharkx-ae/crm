import type { FastifyPluginAsync } from 'fastify';
import { okResponse } from '../../contracts/auth.ts';
import {
  resetTourParams,
  tourParams,
  tourProgressInput,
  tourState,
  tourStatesResponse,
} from '../../contracts/tour.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { listTours, resetTour, saveTour } from './service.ts';

// Own progress uses `tour.manage_own` (every role, no project). The service writes only session.userId.
export const tourRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/me/tours',
      access: 'session',
      action: 'tour.manage_own',
      response: tourStatesResponse,
    },
    async ({ session }) => listTours(session),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/me/tours/:tourId',
      access: 'session',
      action: 'tour.manage_own',
      params: tourParams,
      body: tourProgressInput,
      response: tourState,
      audit: 'none',
    },
    async ({ params, body, session }) => saveTour(session, params.tourId, body),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/users/:userId/tours/:tourId/reset',
      access: 'session',
      action: 'tour.reset',
      params: resetTourParams,
      response: okResponse,
      audit: 'one',
    },
    async ({ params, session }) => resetTour(session, params.userId, params.tourId),
  );
};
