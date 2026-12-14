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
  addNoteRequest,
  addNoteResponse,
  assignLeadRequest,
  assignLeadResponse,
  leadDetail,
  leadNotesResponse,
  leadsPage,
  leadsQuery,
  markLeadRequest,
  markLeadResponse,
  projectScope,
} from '../../contracts/leads.ts';
import { projectOptionsResponse } from '../../contracts/projects.ts';
import { defineRoute, sessionTokenOf } from '../../lib/http/route.ts';
import { devLogin, getMe, login, logout, resendCode, verifyCode } from '../auth/index.ts';
import {
  addLeadNote,
  assignLead,
  getLead,
  listLeadNotes,
  listLeads,
  markLead,
} from '../leads/index.ts';
import { listProjectOptions } from '../projects/index.ts';

// M2 + M3 (docs/specs/M2-M3-mobile-api-signin-leads.md). The phone's route group: the same services, the same can()
// rules, the same response schemas and the same audit rows as the web routes of the same name, reached without the
// internal token and with `Authorization: Bearer <session token>`. Each route below has a web twin; the parity test
// (mobile.parity.test.ts) fails if a declaration drifts from it. Reset and invite are not here: they open the web page.
const emptyBody = z.object({}).default({});
const idParams = z.object({ id: z.uuid() });

export const mobileRoutes: FastifyPluginAsync<{ devLogin?: boolean }> = async (app, opts) => {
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
};
