import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  deleteChatResponse,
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
} from '../../../contracts/inbox.ts';
import {
  WA_MAX_FILE_BYTES,
  waMediaResponse,
  waSendMediaRequest,
  waSendRequest,
  waSendResponse,
} from '../../../contracts/whatsapp.ts';
import { defineRoute } from '../../../lib/http/route.ts';
import { markChatAsLead } from '../mark-as-lead.ts';
import { retryWhatsAppMessage, sendWhatsAppMedia, sendWhatsAppMessage } from '../send.ts';
import { deleteChat } from './delete-chat.ts';
import { listInboxChats } from './list.ts';
import { getMessagePhoto } from './photo.ts';
import { markChatRead } from './read-state.ts';
import { setChatStar } from './star.ts';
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

  // R9: star or unstar a chat for the signed-in user. Per-user UI state, so no audit row (like the read marker).
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/inbox/chats/:conversationId/star',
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

  // A chat is not a lead until a person marks it as one (staff, or a user of this client: `lead.mark`). One audit row.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/whatsapp/conversations/:conversationId/lead',
      access: 'session',
      params: threadParams,
      action: ({ params: p }) => ({ action: 'lead.mark' as const, projectId: p.projectId }),
      response: markChatAsLeadResponse,
      audit: 'none',
    },
    async ({ params: p, session }) => markChatAsLead(session, p.projectId, p.conversationId),
  );

  // R9: delete one chat with its messages and photos. Staff only (`contact.delete`); one audit row with counts.
  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/projects/:projectId/inbox/chats/:conversationId',
      access: 'session',
      params: threadParams,
      action: ({ params: p }) => ({ action: 'contact.delete' as const, projectId: p.projectId }),
      response: deleteChatResponse,
      audit: 'one',
    },
    async ({ params: p, session }) => deleteChat(session, p.projectId, p.conversationId),
  );

  // R8: staff reply to a customer (text, inside the 24 h window). The row is stored `pending`; the worker sends it.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/whatsapp/conversations/:conversationId/messages',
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

  // R15: staff send one photo, video or document. The body is the raw bytes (octet-stream, a Fastify built-in parser: no
  // multipart dependency); this scope alone takes a 16 MB body, every other route keeps the 256 KiB default. The
  // headroom covers nothing else: the file is checked against the cap again, from the bytes, in `sendWhatsAppMedia`.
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
        url: '/projects/:projectId/whatsapp/conversations/:conversationId/media',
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

  // R8: send a failed message again (only failures that can pass).
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/whatsapp/messages/:messageId/retry',
      access: 'session',
      params: photoParams,
      action: ({ params: p }) => ({ action: 'whatsapp.send' as const, projectId: p.projectId }),
      response: waSendResponse,
      audit: 'one',
    },
    async ({ params: p, session }) => retryWhatsAppMessage(session, p.projectId, p.messageId),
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
