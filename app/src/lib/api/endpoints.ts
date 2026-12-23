import {
  activeSessionResponse,
  codeSentResponse,
  loginResponse,
  meResponse,
  okResponse,
} from '../../contracts/auth.ts';
import {
  type InboxTab,
  inboxChatsPage,
  inboxSummary,
  inboxThreadPage,
  markChatReadResponse,
  setChatStarResponse,
} from '../../contracts/inbox.ts';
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
import { type PushPrefs, pushPrefs } from '../../contracts/push.ts';
import { overviewResponse } from '../../contracts/reports.ts';
import { task, tasksResponse } from '../../contracts/tasks.ts';
import { waMediaResponse, waSendResponse } from '../../contracts/whatsapp.ts';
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

    // push (M4): this phone's token, and the person's own preferences
    registerDevice: (token: string, platform: 'ios' | 'android') =>
      client.request(okResponse, '/devices', { body: { token, platform } }),
    removeDevice: (token: string) =>
      client.request(okResponse, '/devices/remove', { body: { token } }),
    notificationPrefs: () => client.request(pushPrefs, '/notification-prefs'),
    saveNotificationPrefs: (prefs: PushPrefs) =>
      client.request(pushPrefs, '/notification-prefs', { method: 'PUT', body: prefs }),

    projects: () => client.request(projectOptionsResponse, '/projects/options'),

    overview: (projectId: string) =>
      client.request(overviewResponse, `/reports/overview${scope(projectId)}`),

    inboxSummary: (projectId: string) =>
      client.request(inboxSummary, `/projects/${projectId}/inbox/summary`),
    inboxChats: (
      projectId: string,
      query: { tab?: InboxTab; q?: string; cursor?: string; limit?: number } = {},
    ) =>
      client.request(
        inboxChatsPage,
        `/projects/${projectId}/inbox/chats${queryString({ limit: 30, ...query })}`,
      ),
    inboxThread: (
      projectId: string,
      conversationId: string,
      query: { before?: string; limit?: number } = {},
    ) =>
      client.request(
        inboxThreadPage,
        `/projects/${projectId}/inbox/chats/${conversationId}/messages${queryString({ limit: 40, ...query })}`,
      ),
    markChatRead: (projectId: string, conversationId: string, readUpTo: string) =>
      client.request(
        markChatReadResponse,
        `/projects/${projectId}/inbox/chats/${conversationId}/read`,
        { body: { readUpTo } },
      ),

    /** R9: star or unstar a chat for the signed-in person. */
    starChat: (projectId: string, conversationId: string, starred: boolean) =>
      client.request(
        setChatStarResponse,
        `/projects/${projectId}/inbox/chats/${conversationId}/star`,
        { body: { starred } },
      ),
    /** R7, R15: the stored file of one message, as base64. Held in memory only. */
    messageMedia: (projectId: string, messageId: string) =>
      client.request(
        waMediaResponse,
        `/projects/${projectId}/whatsapp/messages/${messageId}/media`,
      ),

    /** R8, decision 7b: a text reply. The same request id returns the message already queued (a double tap). */
    sendMessage: (
      projectId: string,
      conversationId: string,
      text: string,
      clientRequestId: string,
    ) =>
      client.request(
        waSendResponse,
        `/projects/${projectId}/whatsapp/conversations/${conversationId}/messages`,
        { body: { text, clientRequestId } },
      ),
    /** R8: send a failed reply again (the api refuses the failures that cannot pass). */
    retryMessage: (projectId: string, messageId: string) =>
      client.request(
        waSendResponse,
        `/projects/${projectId}/whatsapp/messages/${messageId}/retry`,
        {
          body: {},
        },
      ),

    tasks: (projectId: string, status: 'open' | 'done' = 'open') =>
      client.request(tasksResponse, `/projects/${projectId}/tasks${queryString({ status })}`),
    completeTask: (projectId: string, id: string) =>
      client.request(task, `/projects/${projectId}/tasks/${id}/done`, { body: { projectId } }),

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
