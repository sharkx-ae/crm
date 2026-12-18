import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  inboxChatsPage,
  inboxChatsQuery,
  inboxMessagesQuery,
  inboxSummary,
  inboxThreadPage,
  markChatReadRequest,
  markChatReadResponse,
} from '../../../contracts/inbox.ts';
import { waMediaResponse } from '../../../contracts/whatsapp.ts';
import { defineRoute } from '../../../lib/http/route.ts';
import { listInboxChats } from './list.ts';
import { getMessagePhoto } from './photo.ts';
import { markChatRead } from './read-state.ts';
import { getInboxSummary } from './summary.ts';
import { getInboxThread } from './thread.ts';

const projectParams = z.object({ projectId: z.uuid() });
const threadParams = z.object({ projectId: z.uuid(), conversationId: z.uuid() });

const photoParams = z.object({ projectId: z.uuid(), messageId: z.uuid() });

const chatRead = (projectId: string) => ({ action: 'chat.read' as const, projectId });

export function registerInboxRoutes(app: FastifyInstance): void {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/inbox/summary',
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
      url: '/projects/:projectId/inbox/chats',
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
      url: '/projects/:projectId/inbox/chats/:conversationId/messages',
      access: 'session',
      params: threadParams,
      query: inboxMessagesQuery,
      action: ({ params: p }) => chatRead(p.projectId),
      response: inboxThreadPage,
    },
    async ({ params: p, query, session }) =>
      getInboxThread(session, p.projectId, p.conversationId, query),
  );

  // Opening a chat stores a per-user marker. That is UI state, not a business change, so it writes no audit row.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/inbox/chats/:conversationId/read',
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

  // R7: the photo of one message, as base64 for the BFF to decode. Media read follows inbox read (`chat.read`); a client
  // user of another client gets 404 from the route guard, and row-level security hides the rest. Never cached: every non-public route carries `Cache-Control: no-store` from the http plugin, and the BFF adds `private`.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/whatsapp/messages/:messageId/media',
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
}
