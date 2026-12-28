import {
  type InviteRequest,
  type ListUsersQuery,
  listUsersResponse,
  okResponse,
  userSummary,
} from '../../contracts/auth.ts';
import type { ApiClient } from './client.ts';
import { queryString } from './query-string.ts';

/** M17 S1, M19 S2. Spread into `createEndpoints`. */
export const usersEndpoints = (client: ApiClient) => ({
  users: (query: ListUsersQuery) =>
    client.request(listUsersResponse, `/users${queryString(query)}`),
  inviteUser: (body: InviteRequest) => client.request(userSummary, '/users/invite', { body }),
  resendInvite: (userId: string) =>
    client.request(userSummary, `/users/${userId}/invite`, { method: 'POST' }),
  setUserStatus: (userId: string, body: { status: 'active' | 'disabled'; projectId?: string }) =>
    client.request(userSummary, `/users/${userId}/status`, { body }),
  deleteClientUser: (projectId: string, userId: string) =>
    client.request(okResponse, `/projects/${projectId}/client-users/${userId}`, {
      method: 'DELETE',
    }),
  /** Affects the web only: the app has no tour. */
  resetTour: (userId: string) =>
    client.request(okResponse, `/users/${userId}/tours/welcome/reset`, { method: 'POST' }),
});
