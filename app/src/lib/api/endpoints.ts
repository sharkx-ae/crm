import {
  activeSessionResponse,
  codeSentResponse,
  loginResponse,
  meResponse,
  okResponse,
} from '../../contracts/auth.ts';
import {
  addNoteResponse,
  assignLeadResponse,
  type LeadTab,
  leadDetail,
  leadNotesResponse,
  leadsPage,
  markLeadResponse,
} from '../../contracts/leads.ts';
import { projectOptionsResponse } from '../../contracts/projects.ts';
import type { ApiClient } from './client.ts';

// Every call the app makes, typed with the shared contracts (the very schemas the api answers with). Paths are
// relative to /m/v1. Nothing here caches: the lists live in memory in the screens (M0 decision 5).
export type LeadsQuery = {
  projectId: string;
  tab?: LeadTab;
  q?: string;
  source?: string;
  owner?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
};

/** `?a=1&b=2` from the defined values only. */
export function queryString(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export type Endpoints = ReturnType<typeof createEndpoints>;

export function createEndpoints(client: ApiClient) {
  const scope = (projectId: string) => queryString({ projectId });
  return {
    // sign-in (the pending token is the bearer for code verify, resend and logout)
    login: (body: { email: string; password: string }, deviceToken?: string) =>
      client.request(loginResponse, '/auth/login', {
        body,
        auth: false,
        headers: deviceToken ? { 'x-device-token': deviceToken } : undefined,
      }),
    /** Development only: a session without a password, from a local api started with MOBILE_DEV_LOGIN=true. */
    devLogin: (as: 'client' | 'staff') =>
      client.request(activeSessionResponse, '/auth/dev-login', { body: { as }, auth: false }),
    verifyCode: (code: string, trustDevice: boolean) =>
      client.request(activeSessionResponse, '/auth/code/verify', { body: { code, trustDevice } }),
    resendCode: () => client.request(codeSentResponse, '/auth/code/send', { body: {} }),
    logout: () => client.request(okResponse, '/auth/logout', { body: {} }),
    me: () => client.request(meResponse, '/me'),

    projects: () => client.request(projectOptionsResponse, '/projects/options'),

    leads: (query: LeadsQuery) =>
      client.request(leadsPage, `/leads${queryString({ limit: 20, ...query })}`),
    lead: (id: string, projectId: string) =>
      client.request(leadDetail, `/leads/${id}${scope(projectId)}`),
    markLead: (
      id: string,
      body: { projectId: string; to: 'mql' | 'sql' | 'not_qualified'; reason?: string },
    ) => client.request(markLeadResponse, `/leads/${id}/status`, { body }),
    assignLead: (id: string, body: { projectId: string; ownerId: string | null }) =>
      client.request(assignLeadResponse, `/leads/${id}/assign`, { body }),
    notes: (id: string, projectId: string) =>
      client.request(leadNotesResponse, `/leads/${id}/notes${scope(projectId)}`),
    addNote: (id: string, body: { projectId: string; text: string }) =>
      client.request(addNoteResponse, `/leads/${id}/notes`, { body }),
  };
}
