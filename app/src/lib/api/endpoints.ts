import {
  activeSessionResponse,
  codeSentResponse,
  loginResponse,
  meResponse,
  okResponse,
} from '../../contracts/auth.ts';
import { type ContactsQuery, contactProfile, contactsPage } from '../../contracts/contacts.ts';
import { type CsvMapping, csvImportResponse, csvStageResponse } from '../../contracts/csv.ts';
import { formSnippetResponse } from '../../contracts/forms.ts';
import {
  connectionsResponse,
  disconnectResponse,
  googleWebhookResponse,
  type HubPlatform,
  hubResponse,
  leadFormsResponse,
  listChoicesResponse,
  startConnectResponse,
} from '../../contracts/hub.ts';
import {
  type InboxTab,
  inboxChatsPage,
  inboxSummary,
  inboxThreadPage,
  markChatAsLeadResponse,
  markChatReadResponse,
  setChatStarResponse,
} from '../../contracts/inbox.ts';
import {
  addNoteResponse,
  assignLeadResponse,
  type LeadExportRequest,
  type LeadTab,
  leadDetail,
  leadExportRows,
  leadNotesResponse,
  leadsPage,
  type MappingTarget,
  markLeadResponse,
  type UpdateLeadRequest,
  updateLeadResponse,
} from '../../contracts/leads.ts';
import { type BoardQuery, boardResponse, moveLeadStageResponse } from '../../contracts/pipeline.ts';
import {
  type CreateProjectRequest,
  createProjectResponse,
  projectDetail,
  projectFaviconResponse,
  projectOptionsResponse,
  projectsHomeResponse,
  type UpdateProjectDetailsRequest,
} from '../../contracts/projects.ts';
import { type PushPrefs, pushPrefs } from '../../contracts/push.ts';
import { overviewResponse, reportsBreakdown } from '../../contracts/reports.ts';
import { task, tasksResponse } from '../../contracts/tasks.ts';
import {
  type CreateTicketRequest,
  type SetTicketStatusRequest,
  type TicketsQuery,
  ticketDetail,
  ticketsPage,
} from '../../contracts/tickets.ts';
import {
  waMediaResponse,
  waNumberDeleteCounts,
  waNumbersResponse,
  waSendResponse,
} from '../../contracts/whatsapp.ts';
import type { ApiClient } from './client.ts';
import { conversionEndpoints } from './conversion-endpoints.ts';
import { projectSettingsEndpoints } from './project-settings-endpoints.ts';
import { queryString } from './query-string.ts';
import { signInEndpoints } from './sign-in-endpoints.ts';
import { stagesAuditEndpoints } from './stages-audit-endpoints.ts';
import { usersEndpoints } from './users-endpoints.ts';

export { queryString };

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
    /** `timeoutMs`: the launch check gives up sooner than a normal call, so an unreachable api shows its error screen
     * after a few seconds instead of holding the splash for the full 15. */
    me: (opts?: { timeoutMs?: number }) =>
      client.request(
        meResponse,
        '/me',
        opts?.timeoutMs ? { timeoutMs: opts.timeoutMs } : undefined,
      ),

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

    // M16 S1: the connectors of a client project, the staff list of every client project's connectors, taking one
    // connection apart, and the WhatsApp numbers (disconnect, and for staff the counts and the delete).
    integrations: (projectId: string) =>
      client.request(hubResponse, `/projects/${projectId}/integrations`),
    connections: (attention: 'needs' | 'all') =>
      client.request(connectionsResponse, `/connections${queryString({ attention })}`),
    disconnectIntegration: (projectId: string, platform: HubPlatform, numberId?: string) =>
      client.request(
        disconnectResponse,
        `/projects/${projectId}/integrations/${platform}/disconnect`,
        {
          body: { projectId, ...(numberId ? { numberId } : {}) },
        },
      ),
    // M16 S4: the website form. Starting it gives the key and the saved site addresses. The sign-in connectors are in
    // sign-in-endpoints.ts (M16 S2).
    startWebsiteForm: (projectId: string) =>
      client.request(startConnectResponse, `/projects/${projectId}/integrations/website/connect`, {
        body: { projectId },
      }),
    saveFormOrigins: (projectId: string, origins: string[]) =>
      client.request(formSnippetResponse, `/projects/${projectId}/forms/origins`, {
        method: 'PUT',
        body: { projectId, origins },
      }),
    rotateFormKey: (projectId: string) =>
      client.request(formSnippetResponse, `/projects/${projectId}/forms/rotate`, {
        body: { projectId },
      }),
    // M16 S3: the account, the forms and the fields of a connection that is signed in.
    integrationChoices: (projectId: string, platform: HubPlatform) =>
      client.request(
        listChoicesResponse,
        `/projects/${projectId}/integrations/${platform}/choices`,
      ),
    saveIntegrationChoices: (projectId: string, platform: HubPlatform, ids: string[]) =>
      client.request(okResponse, `/projects/${projectId}/integrations/${platform}/choices`, {
        method: 'PUT',
        body: { projectId, ids },
      }),
    connectedForms: (projectId: string, platform: HubPlatform) =>
      client.request(leadFormsResponse, `/projects/${projectId}/integrations/${platform}/forms`),
    googleWebhook: (projectId: string) =>
      client.request(googleWebhookResponse, `/projects/${projectId}/integrations/google/webhook`),
    saveFormMapping: (formId: string, projectId: string, mapping: Record<string, MappingTarget>) =>
      client.request(okResponse, `/lead-forms/${formId}/mapping`, {
        method: 'PUT',
        body: { projectId, mapping },
      }),
    waNumbers: (projectId: string) =>
      client.request(waNumbersResponse, `/projects/${projectId}/whatsapp/numbers`),
    waNumberDeleteCounts: (projectId: string, numberId: string) =>
      client.request(
        waNumberDeleteCounts,
        `/projects/${projectId}/whatsapp/numbers/${numberId}/delete-counts`,
      ),
    deleteWaNumber: (projectId: string, numberId: string) =>
      client.request(waNumberDeleteCounts, `/projects/${projectId}/whatsapp/numbers/${numberId}`, {
        method: 'DELETE',
      }),

    // M18 S1: the Reports screen. The same query as the web (range, or both dates, then the filters).
    reportsBreakdown: (
      projectId: string,
      query: {
        range?: number;
        from?: string;
        to?: string;
        source?: string;
        status?: string;
        campaign?: string;
      } = {},
    ) =>
      client.request(reportsBreakdown, `/reports/breakdown${queryString({ projectId, ...query })}`),

    inboxSummary: (projectId: string) =>
      client.request(inboxSummary, `/projects/${projectId}/inbox/summary`),
    inboxChats: (
      projectId: string,
      query: {
        tab?: InboxTab;
        numberId?: string;
        q?: string;
        cursor?: string;
        limit?: number;
      } = {},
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
    /** R15, decision 7c: one photo, video or document with an optional caption. The file goes up as raw bytes; the api
     * decides its type from the bytes. The same request id returns the message already queued (a double tap). */
    sendMedia: (
      projectId: string,
      conversationId: string,
      file: { body: Blob; name: string },
      caption: string,
      clientRequestId: string,
    ) =>
      client.request(
        waSendResponse,
        `/projects/${projectId}/whatsapp/conversations/${conversationId}/media${queryString({
          clientRequestId,
          fileName: file.name,
          caption: caption.trim() || undefined,
        })}`,
        {
          raw: { body: file.body, contentType: 'application/octet-stream' },
          timeoutMs: 90_000,
        },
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

    /** M10 S1: a chat is not a lead until a person marks it. Safe to repeat: the same lead comes back. */
    markChatAsLead: (projectId: string, conversationId: string) =>
      client.request(
        markChatAsLeadResponse,
        `/projects/${projectId}/whatsapp/conversations/${conversationId}/lead`,
        { body: {} },
      ),

    /** M11: staff leave projectId out and read every client project; a client user names its own. */
    tickets: (query: Partial<TicketsQuery>) =>
      client.request(ticketsPage, `/tickets${queryString({ limit: 20, ...query })}`),
    ticket: (id: string, projectId: string) =>
      client.request(ticketDetail, `/tickets/${id}${scope(projectId)}`),
    createTicket: (body: CreateTicketRequest) => client.request(ticketDetail, '/tickets', { body }),
    setTicketStatus: (id: string, body: SetTicketStatusRequest) =>
      client.request(ticketDetail, `/tickets/${id}/status`, { body }),

    tasks: (projectId: string, status: 'open' | 'done' = 'open') =>
      client.request(tasksResponse, `/projects/${projectId}/tasks${queryString({ status })}`),
    completeTask: (projectId: string, id: string) =>
      client.request(task, `/projects/${projectId}/tasks/${id}/done`, { body: { projectId } }),

    // M18 S3: the lead file goes up as raw bytes (checked only), then one tap starts it, then it is read until done.
    stageCsv: (projectId: string, file: Blob) =>
      client.request(csvStageResponse, `/projects/${projectId}/csv-imports`, {
        raw: { body: file, contentType: 'application/octet-stream' },
        timeoutMs: 120_000,
      }),
    startCsv: (projectId: string, uploadId: string, mapping: CsvMapping) =>
      client.request(csvImportResponse, `/projects/${projectId}/csv-imports/${uploadId}/start`, {
        body: { projectId, mapping },
      }),
    csvImport: (projectId: string, uploadId: string) =>
      client.request(csvImportResponse, `/projects/${projectId}/csv-imports/${uploadId}`),
    // M18 S2: one chunk of the leads file, with the list's filters; the app asks again with the cursor until there is none.
    exportLeads: (body: LeadExportRequest) =>
      client.request(leadExportRows, '/leads/export', { body }),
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
    /** M24 S8: edit a lead (staff). Only the changed fields are sent; null clears one. */
    updateLead: (id: string, body: UpdateLeadRequest) =>
      client.request(updateLeadResponse, `/leads/${id}`, { method: 'PATCH', body }),
    /** M24 S8: delete a lead for good (staff). Its contact and chat stay. */
    deleteLead: (id: string, projectId: string) =>
      client.request(okResponse, `/leads/${id}${scope(projectId)}`, { method: 'DELETE' }),
    notes: (id: string, projectId: string) =>
      client.request(leadNotesResponse, `/leads/${id}/notes${scope(projectId)}`),
    addNote: (id: string, body: { projectId: string; text: string }) =>
      client.request(addNoteResponse, `/leads/${id}/notes`, { body }),

    /** M15: staff only. */
    contacts: (query: Partial<ContactsQuery> & { projectId: string }) =>
      client.request(contactsPage, `/contacts${queryString({ limit: 20, ...query })}`),
    contact: (id: string, projectId: string) =>
      client.request(contactProfile, `/contacts/${id}${scope(projectId)}`),
    deleteContact: (id: string, projectId: string) =>
      client.request(okResponse, `/contacts/${id}${scope(projectId)}`, { method: 'DELETE' }),

    /** M14: staff only. */
    pipeline: (projectId: string, query: BoardQuery = {}) =>
      client.request(boardResponse, `/projects/${projectId}/pipeline${queryString(query)}`),
    moveLead: (projectId: string, leadId: string, stageId: string) =>
      client.request(moveLeadStageResponse, `/projects/${projectId}/leads/${leadId}/stage`, {
        body: { projectId, stageId },
      }),

    /** M19 S1: staff only; creating is for the super admin. */
    clients: (q?: string) => client.request(projectsHomeResponse, `/projects${queryString({ q })}`),
    project: (id: string) => client.request(projectDetail, `/projects/${id}`),
    projectFavicon: (id: string) =>
      client.request(projectFaviconResponse, `/projects/${id}/favicon`),
    createProject: (body: CreateProjectRequest) =>
      client.request(createProjectResponse, '/projects', { body }),
    updateClient: (body: UpdateProjectDetailsRequest) =>
      client.request(projectDetail, `/projects/${body.projectId}/details`, {
        method: 'PATCH',
        body,
      }),

    // Settings, Team and Audit log: each area keeps its calls in its own file.
    ...usersEndpoints(client),
    ...projectSettingsEndpoints(client),
    ...conversionEndpoints(client),
    ...stagesAuditEndpoints(client),
    ...signInEndpoints(client),
  };
}
