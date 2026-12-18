import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  waConnectRequest,
  waConnectResponse,
  waNumberDeleteCounts,
  waNumbersResponse,
} from '../../contracts/whatsapp.ts';
import type { ApiEnv } from '../../lib/env.ts';
import { defineRoute } from '../../lib/http/route.ts';
import type { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { connectConfigOf } from '../integrations/connect/config.ts';
import { deleteWhatsAppNumber, previewNumberDelete } from './delete-number.ts';
import { registerInboxRoutes } from './inbox/routes.ts';
import { connectWhatsApp, listWaNumbers, waConfigOf } from './service.ts';

const params = z.object({ projectId: z.uuid() });
const numberParams = params.extend({ numberId: z.uuid() });

// F3a / F3.1. `integration.manage` is every role: a SHARKX user or the client's own user connects the client's numbers
// (PRD F3). A client asking about another client's project gets 404 from the route guard, never 403.
export const whatsappRoutes: FastifyPluginAsync<{
  env: ApiEnv;
  enqueue?: typeof defaultEnqueue;
}> = async (app, { env, enqueue }) => {
  const cfg = waConfigOf(env);
  const connectCfg = connectConfigOf(env);
  registerInboxRoutes(app);

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/whatsapp/numbers',
      access: 'session',
      params,
      action: ({ params: p }) => ({ action: 'integration.manage', projectId: p.projectId }),
      response: waNumbersResponse,
    },
    async ({ params: p, session }) => listWaNumbers(session, p.projectId, cfg),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/whatsapp/connect',
      access: 'session',
      params,
      body: waConnectRequest,
      action: ({ params: p }) => ({ action: 'integration.manage', projectId: p.projectId }),
      response: waConnectResponse,
      audit: 'one',
    },
    async ({ params: p, body, session, req }) =>
      connectWhatsApp(session, p.projectId, body, cfg, req.log, enqueue),
  );

  // R7 S2: what Delete would remove, for the confirmation. Staff only (the people go with the number).
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
      access: 'session',
      params: numberParams,
      action: ({ params: p }) => ({ action: 'contact.delete', projectId: p.projectId }),
      response: waNumberDeleteCounts,
    },
    async ({ params: p, session }) => previewNumberDelete(session, p.projectId, p.numberId),
  );

  // R7 S2: delete a number with its chats, messages, photos and the contacts only reachable through it.
  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/projects/:projectId/whatsapp/numbers/:numberId',
      access: 'session',
      params: numberParams,
      action: ({ params: p }) => ({ action: 'contact.delete', projectId: p.projectId }),
      response: waNumberDeleteCounts,
      audit: 'one',
    },
    async ({ params: p, session, req }) =>
      deleteWhatsAppNumber(session, p.projectId, p.numberId, connectCfg, {
        warn: (o, m) => req.log.warn(o, m),
      }),
  );
};
