import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  activeSessionResponse,
  codeSentResponse,
  loginRequest,
  loginResponse,
  meResponse,
  okResponse,
  verifyCodeRequest,
} from '../../contracts/auth.ts';
import {
  inboxChatsPage,
  inboxChatsQuery,
  inboxMessagesQuery,
  inboxSummary,
  inboxThreadPage,
  markChatAsLeadResponse,
  markChatReadRequest,
  markChatReadResponse,
  setChatStarRequest,
  setChatStarResponse,
} from '../../contracts/inbox.ts';
import {
  addNoteRequest,
  addNoteResponse,
  assignLeadRequest,
  assignLeadResponse,
  deleteLeadRequest,
  leadDetail,
  leadNotesResponse,
  leadsPage,
  leadsQuery,
  markLeadRequest,
  markLeadResponse,
  projectScope,
  updateLeadRequest,
  updateLeadResponse,
} from '../../contracts/leads.ts';
import { projectOptionsResponse } from '../../contracts/projects.ts';
import { pushPrefs, registerDeviceRequest, removeDeviceRequest } from '../../contracts/push.ts';
import { overviewResponse } from '../../contracts/reports.ts';
import { completeTaskRequest, task, tasksQuery, tasksResponse } from '../../contracts/tasks.ts';
import {
  createTicketRequest,
  setTicketStatusRequest,
  ticketDetail,
  ticketScope,
  ticketsPage,
  ticketsQuery,
} from '../../contracts/tickets.ts';
import {
  WA_MAX_FILE_BYTES,
  waMediaResponse,
  waSendMediaRequest,
  waSendRequest,
  waSendResponse,
} from '../../contracts/whatsapp.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute, sessionTokenOf } from '../../lib/http/route.ts';
import { devLogin, getMe, login, logout, resendCode, verifyCode } from '../auth/index.ts';
import {
  addLeadNote,
  assignLead,
  deleteLead,
  getLead,
  listLeadNotes,
  listLeads,
  markLead,
  updateLead,
} from '../leads/index.ts';
import { listProjectOptions } from '../projects/index.ts';
import { getPrefs, registerDevice, removeDevice, savePrefs } from '../push/index.ts';
import { getOverview, limitReports } from '../reports/index.ts';
import { completeTask, listTasks } from '../tasks/index.ts';
import { createTicket, getTicket, listTickets, setTicketStatus } from '../tickets/index.ts';
import {
  getInboxSummary,
  getInboxThread,
  getMessagePhoto,
  listInboxChats,
  markChatAsLead,
  markChatRead,
  retryWhatsAppMessage,
  sendWhatsAppMedia,
  sendWhatsAppMessage,
  setChatStar,
} from '../whatsapp/index.ts';
import { mobileAdminRoutes } from './admin-routes.ts';
import { mobileContactRoutes } from './contacts-routes.ts';
import { mobileConversionRoutes } from './conversion-routes.ts';
import { mobileLeadsExportRoutes } from './leads-export-routes.ts';
import { mobilePipelineRoutes } from './pipeline-routes.ts';
import { mobileProjectSettingsRoutes } from './project-settings-routes.ts';
import { mobileReportRoutes } from './reports-routes.ts';
import { mobileStagesAuditRoutes } from './stages-audit-routes.ts';
import { mobileUsersRoutes } from './users-routes.ts';

// M2 + M3 (docs/specs/M2-M3-mobile-api-signin-leads.md). The phone's route group: the same services, the same can()
// rules, the same response schemas and the same audit rows as the web routes of the same name, reached without the
// internal token and with `Authorization: Bearer <session token>`. Each route below has a web twin; the parity test
// (mobile.parity.test.ts) fails if a declaration drifts from it. Reset and invite are not here: they open the web page.
const emptyBody = z.object({}).default({});
const idParams = z.object({ id: z.uuid() });
const ticketParams = idParams;
const projectParams = z.object({ projectId: z.uuid() });
const threadParams = z.object({ projectId: z.uuid(), conversationId: z.uuid() });
const photoParams = z.object({ projectId: z.uuid(), messageId: z.uuid() });
const taskParams = z.object({ projectId: z.uuid(), id: z.uuid() });
const chatRead = (projectId: string) => ({ action: 'chat.read' as const, projectId });

export const mobileRoutes: FastifyPluginAsync<{ devLogin?: boolean; appUrl: string }> = async (
  app,
  opts,
) => {
  // DEVELOPMENT ONLY and absent unless MOBILE_DEV_LOGIN=true (the api cannot start with it outside APP_ENV=local).
  // It has no web twin on purpose, so the parity test names it as the one allowed exception.
  if (opts.devLogin) {
    app.log.warn('MOBILE_DEV_LOGIN is on: POST /m/v1/auth/dev-login signs in without a password');
    defineRoute(
      app,
      {
        method: 'POST',
        url: '/m/v1/auth/dev-login',
        channel: 'mobile',
        access: 'anon',
        body: z.object({ as: z.enum(['client', 'staff']) }),
        response: activeSessionResponse,
        audit: 'one',
      },
      async ({ body }) => devLogin(body.as),
    );
  }

  // ---- sign-in (the same service, so the same limits, the same one 401 and the same audit rows)
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/auth/login',
      channel: 'mobile',
      access: 'anon',
      body: loginRequest,
      response: loginResponse,
      audit: 'one',
    },
    async ({ body, ip, req }) => {
      const device = req.headers['x-device-token'];
      return login(body, {
        ip,
        forwardedSessionToken: sessionTokenOf(req.headers, 'mobile'),
        forwardedDeviceToken: typeof device === 'string' ? device : undefined,
      });
    },
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/auth/code/verify',
      channel: 'mobile',
      access: 'pending',
      body: verifyCodeRequest,
      response: activeSessionResponse,
      audit: 'one',
    },
    async ({ body, session }) => verifyCode(session, body.code, body.trustDevice),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/auth/code/send',
      channel: 'mobile',
      access: 'pending',
      body: emptyBody,
      response: codeSentResponse,
      audit: 'none',
    },
    async ({ session }) => resendCode(session),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/auth/logout',
      channel: 'mobile',
      access: 'pending',
      body: emptyBody,
      response: okResponse,
      audit: 'one',
    },
    async ({ session }) => {
      await logout(session);
      return { ok: true as const };
    },
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/me',
      channel: 'mobile',
      access: 'pending',
      response: meResponse,
    },
    async ({ session }) => getMe(session),
  );

  // ---- client projects (staff: all, a client user: its own)
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/options',
      channel: 'mobile',
      access: 'session',
      action: 'self',
      response: projectOptionsResponse,
    },
    async ({ session }) => ({ options: await listProjectOptions(session) }),
  );

  // ---- leads
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/leads',
      channel: 'mobile',
      access: 'session',
      query: leadsQuery,
      action: ({ query }) => ({ action: 'lead.read', projectId: query.projectId }),
      response: leadsPage,
    },
    async ({ query, session }) => listLeads(session, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/leads/:id',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      query: projectScope,
      action: ({ query }) => ({ action: 'lead.read', projectId: query.projectId }),
      response: leadDetail,
    },
    async ({ params, query, session }) => getLead(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/leads/:id/status',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: markLeadRequest,
      action: ({ body }) => ({ action: 'lead.mark', projectId: body.projectId }),
      response: markLeadResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => markLead(session, params.id, body),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/leads/:id/assign',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: assignLeadRequest,
      action: ({ body }) => ({ action: 'lead.assign', projectId: body.projectId }),
      response: assignLeadResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => assignLead(session, params.id, body),
  );

  // M24 S8: edit a lead (staff only: `lead.update`), the web's PATCH with the same fields. A body with the name alone, as
  // app versions before M24 send it (M10 S9), is still one of them. The service writes the audit row.
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/m/v1/leads/:id',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: updateLeadRequest,
      action: ({ body }) => ({ action: 'lead.update', projectId: body.projectId }),
      response: updateLeadResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => updateLead(session, params.id, body),
  );

  // M24 S8: delete a lead (staff only: `lead.delete`), twin of the web's DELETE. The service writes the audit row.
  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/m/v1/leads/:id',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      query: deleteLeadRequest,
      action: ({ query }) => ({ action: 'lead.delete', projectId: query.projectId }),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, query, session }) => deleteLead(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/leads/:id/notes',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      query: projectScope,
      action: ({ query }) => ({ action: 'chat.note', projectId: query.projectId }),
      response: leadNotesResponse,
    },
    async ({ params, query, session }) => listLeadNotes(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/leads/:id/notes',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      body: addNoteRequest,
      action: ({ body }) => ({ action: 'chat.note', projectId: body.projectId }),
      response: addNoteResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => addLeadNote(session, params.id, body),
  );

  // ---- M5: inbox (opening a chat stores the per-user read marker, as on the web)
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/inbox/summary',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      action: ({ params: p }) => chatRead(p.projectId),
      response: inboxSummary,
    },
    async ({ params: p, session }) => getInboxSummary(session, p.projectId),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/inbox/chats',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      query: inboxChatsQuery,
      action: ({ params: p }) => chatRead(p.projectId),
      response: inboxChatsPage,
    },
    async ({ params: p, query, session }) => listInboxChats(session, p.projectId, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/inbox/chats/:conversationId/messages',
      channel: 'mobile',
      access: 'session',
      params: threadParams,
      query: inboxMessagesQuery,
      action: ({ params: p }) => chatRead(p.projectId),
      response: inboxThreadPage,
    },
    async ({ params: p, query, session }) =>
      getInboxThread(session, p.projectId, p.conversationId, query),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/inbox/chats/:conversationId/read',
      channel: 'mobile',
      access: 'session',
      params: threadParams,
      body: markChatReadRequest,
      action: ({ params: p }) => chatRead(p.projectId),
      response: markChatReadResponse,
      audit: 'none',
    },
    async ({ params: p, body, session }) =>
      markChatRead(session, p.projectId, p.conversationId, body),
  );

  // ---- M5 (R9, R7, R15): star a chat for the signed-in user, and the file of one message. Same service, action and
  // schemas as the web twins. Deleting a chat or a number stays on the web.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/inbox/chats/:conversationId/star',
      channel: 'mobile',
      access: 'session',
      params: threadParams,
      body: setChatStarRequest,
      action: ({ params: p }) => chatRead(p.projectId),
      response: setChatStarResponse,
      audit: 'none',
    },
    async ({ params: p, body, session }) =>
      setChatStar(session, p.projectId, p.conversationId, body),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/whatsapp/messages/:messageId/media',
      channel: 'mobile',
      access: 'session',
      params: photoParams,
      action: ({ params: p }) => chatRead(p.projectId),
      response: waMediaResponse,
    },
    async ({ params: p, session, reply }) => {
      reply.header('x-content-type-options', 'nosniff');
      return getMessagePhoto(session, p.projectId, p.messageId);
    },
  );

  // ---- M5 (R8, M0 decision 7b): reply with text inside the 24 h window, and send a failed reply again. The same
  // services as the web (whatsapp.send covers staff and a client user on its own project), the same audit row and
  // the same limits. One file per message (R15, decision 7c) is the media route below.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/whatsapp/conversations/:conversationId/messages',
      channel: 'mobile',
      access: 'session',
      params: threadParams,
      body: waSendRequest,
      action: ({ params: p }) => ({ action: 'whatsapp.send' as const, projectId: p.projectId }),
      response: waSendResponse,
      audit: 'one',
    },
    async ({ params: p, body, session }) =>
      sendWhatsAppMessage(session, p.projectId, p.conversationId, body),
  );

  // M5 7c (R15): one photo, video or document per reply. The body is the raw bytes (octet-stream, Fastify's own parser, no
  // multipart dependency); this scope alone takes a 16 MB body, every other route keeps the 256 KiB default. The same
  // service as the web route: the type is decided from the bytes there, never from the name the phone gives.
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: WA_MAX_FILE_BYTES + 1024 },
      (_req, body, done) => done(null, body),
    );
    defineRoute(
      scope,
      {
        method: 'POST',
        url: '/m/v1/projects/:projectId/whatsapp/conversations/:conversationId/media',
        channel: 'mobile',
        access: 'session',
        params: threadParams,
        query: waSendMediaRequest,
        body: z.instanceof(Buffer),
        bodyLimit: WA_MAX_FILE_BYTES + 1024,
        action: ({ params: p }) => ({ action: 'whatsapp.send' as const, projectId: p.projectId }),
        response: waSendResponse,
        audit: 'one',
      },
      async ({ params: p, query, body, session }) =>
        sendWhatsAppMedia(session, p.projectId, p.conversationId, query, body),
    );
  });

  // M11 S1: the phone twins of the R19 ticket routes. Same services, actions, schemas and audit declaration.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/tickets',
      channel: 'mobile',
      access: 'session',
      query: ticketsQuery,
      action: ({ query }) => ({ action: 'ticket.read' as const, projectId: query.projectId }),
      response: ticketsPage,
    },
    async ({ query, session }) => listTickets(session, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/tickets/:id',
      channel: 'mobile',
      access: 'session',
      params: ticketParams,
      query: ticketScope,
      action: ({ query }) => ({ action: 'ticket.read' as const, projectId: query.projectId }),
      response: ticketDetail,
    },
    async ({ params, query, session }) => getTicket(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/tickets',
      channel: 'mobile',
      access: 'session',
      body: createTicketRequest,
      action: ({ body }) => ({ action: 'ticket.create' as const, projectId: body.projectId }),
      response: ticketDetail,
      audit: 'none',
    },
    async ({ body, session }) => createTicket(session, body),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/tickets/:id/status',
      channel: 'mobile',
      access: 'session',
      params: ticketParams,
      body: setTicketStatusRequest,
      action: ({ body }) => ({ action: 'ticket.manage' as const, projectId: body.projectId }),
      response: ticketDetail,
      audit: 'none',
    },
    async ({ params, body, session }) => setTicketStatus(session, params.id, body),
  );

  // M10 S1: a chat is not a lead until a person marks it. Same service, action and schema as the web twin; the service
  // writes the audit row (one), so the route says 'none'. Calling it twice returns the same lead with created: false.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/whatsapp/conversations/:conversationId/lead',
      channel: 'mobile',
      access: 'session',
      params: threadParams,
      action: ({ params: p }) => ({ action: 'lead.mark' as const, projectId: p.projectId }),
      response: markChatAsLeadResponse,
      audit: 'none',
    },
    async ({ params: p, session }) => markChatAsLead(session, p.projectId, p.conversationId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/whatsapp/messages/:messageId/retry',
      channel: 'mobile',
      access: 'session',
      params: photoParams,
      action: ({ params: p }) => ({ action: 'whatsapp.send' as const, projectId: p.projectId }),
      response: waSendResponse,
      audit: 'one',
    },
    async ({ params: p, session }) => retryWhatsAppMessage(session, p.projectId, p.messageId),
  );

  // ---- M5: tasks (task.manage: staff, and since R16 the client's own users, for their own project only)
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/tasks',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      query: tasksQuery.omit({ projectId: true }),
      action: ({ params }) => ({ action: 'task.manage', projectId: params.projectId }),
      response: tasksResponse,
    },
    async ({ params, query, session }) =>
      listTasks(session, { ...query, projectId: params.projectId }),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/tasks/:id/done',
      channel: 'mobile',
      access: 'session',
      params: taskParams,
      body: completeTaskRequest,
      action: ({ params }) => ({ action: 'task.manage', projectId: params.projectId }),
      response: task,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (params.projectId !== body.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return completeTask(session, params.projectId, params.id);
    },
  );

  // ---- M5: overview numbers (every role reads its own client project; the service picks the shape)
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/reports/overview',
      channel: 'mobile',
      access: 'session',
      query: projectScope,
      action: ({ query }) => ({ action: 'report.read', projectId: query.projectId }),
      response: overviewResponse,
    },
    async ({ query, session }) => {
      await limitReports(session.userId);
      return getOverview(session, query.projectId);
    },
  );

  // M18 S1: the Reports breakdown (its own file, so this list stays short).
  await app.register(mobileReportRoutes);
  await app.register(mobileLeadsExportRoutes);

  // ---- M4: push (phone only: the web has no push, so these four have no web twin; the parity test names them).
  // Device and preference state is the person's own and writes no audit row, like opening a chat.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/devices',
      channel: 'mobile',
      access: 'session',
      action: 'self',
      body: registerDeviceRequest,
      response: okResponse,
      audit: 'none',
    },
    async ({ body, session }) => {
      await registerDevice(session, body);
      return { ok: true as const };
    },
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/devices/remove',
      channel: 'mobile',
      access: 'session',
      action: 'self',
      body: removeDeviceRequest,
      response: okResponse,
      audit: 'none',
    },
    async ({ body, session }) => {
      await removeDevice(session, body.token);
      return { ok: true as const };
    },
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/notification-prefs',
      channel: 'mobile',
      access: 'session',
      action: 'self',
      response: pushPrefs,
    },
    async ({ session }) => getPrefs(session),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/notification-prefs',
      channel: 'mobile',
      access: 'session',
      action: 'self',
      body: pushPrefs,
      response: pushPrefs,
      audit: 'none',
    },
    async ({ body, session }) => savePrefs(session, body),
  );

  await app.register(mobileContactRoutes); // M15
  await app.register(mobilePipelineRoutes); // M14
  await app.register(mobileAdminRoutes, { appUrl: opts.appUrl }); // M19
  await app.register(mobileUsersRoutes, { appUrl: opts.appUrl }); // M17 S1, M19 S2
  await app.register(mobileProjectSettingsRoutes); // M17 S2, S4
  await app.register(mobileConversionRoutes); // M17 S3
  await app.register(mobileStagesAuditRoutes); // M17 S5, M19 S3
};
