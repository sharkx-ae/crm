import type { FastifyPluginAsync } from 'fastify';
import {
  markNotificationsReadRequest,
  markNotificationsReadResponse,
  notificationsQuery,
  notificationsResponse,
} from '../../contracts/notifications.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { listNotifications, markNotificationsRead } from './read.ts';

export const notificationRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/notifications',
      access: 'session',
      query: notificationsQuery,
      action: 'self',
      response: notificationsResponse,
    },
    async ({ query, session }) => listNotifications(session, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/notifications/read',
      access: 'session',
      body: markNotificationsReadRequest,
      action: 'self',
      response: markNotificationsReadResponse,
      audit: 'one',
    },
    async ({ body, session }) => markNotificationsRead(session, body.projectId),
  );
};
