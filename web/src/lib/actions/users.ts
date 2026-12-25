'use server';

import { z } from 'zod';
import {
  inviteRequest,
  okResponse,
  setUserStatusRequest,
  userSummary,
} from '../../contracts/auth.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

// Owned by John (F2b Team, F10a Client users); written here so the shapes and the can() checks are in one place.
// can() runs here for UX; the api re-checks everything.

export const inviteUser = defineAction(
  {
    input: inviteRequest,
    action: (i) =>
      i.kind === 'manager'
        ? { action: 'user.manage' }
        : { action: 'clientuser.manage', projectId: i.projectId },
  },
  async ({ input }) => apiCall(userSummary, '/users/invite', { method: 'POST', body: input }),
);

export const setUserStatus = defineAction(
  {
    input: z.object({ userId: z.uuid() }).and(setUserStatusRequest),
    // Which action applies depends on who the target is; the api decides, this only needs a signed-in staff user.
    action: 'clientuser.manage',
  },
  async ({ input }) =>
    apiCall(userSummary, `/users/${input.userId}/status`, {
      method: 'POST',
      body: { status: input.status, projectId: input.projectId },
    }),
);

// A fresh 72-hour link for someone who has not accepted yet. The api decides who may resend whom, as for setUserStatus.
export const resendInvite = defineAction(
  { input: z.object({ userId: z.uuid() }), action: 'clientuser.manage' },
  async ({ input }) => apiCall(userSummary, `/users/${input.userId}/invite`, { method: 'POST' }),
);

// Staff: one client user is deleted for good (signed out, open invite link stopped). The project and its data stay.
export const deleteClientUser = defineAction(
  {
    input: z.object({ projectId: z.uuid(), userId: z.uuid() }),
    action: (i) => ({ action: 'clientuser.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(okResponse, `/projects/${input.projectId}/client-users/${input.userId}`, {
      method: 'DELETE',
    }),
);

// Super admin only: a manager is deleted for good (their leads become unassigned).
export const deleteManager = defineAction(
  {
    input: z.object({ userId: z.uuid() }),
    action: () => ({ action: 'user.manage' }),
  },
  async ({ input }) => apiCall(okResponse, `/users/${input.userId}`, { method: 'DELETE' }),
);
