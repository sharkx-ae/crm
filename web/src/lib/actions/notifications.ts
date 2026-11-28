'use server';

import {
  markNotificationsReadRequest,
  markNotificationsReadResponse,
} from '../../contracts/notifications.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

export const markNotificationsRead = defineAction(
  // `self` is a route-level access (any signed-in user), not a CONTRACTS action. The api enforces it.
  { input: markNotificationsReadRequest },
  async ({ input }) =>
    apiCall(markNotificationsReadResponse, '/notifications/read', { method: 'POST', body: input }),
);
