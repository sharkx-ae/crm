'use server';

import { z } from 'zod';
import { iso } from '../../contracts/common.ts';
import {
  deleteChatResponse,
  markChatAsLeadResponse,
  markChatReadResponse,
  setChatStarResponse,
} from '../../contracts/inbox.ts';
import { waSendResponse } from '../../contracts/whatsapp.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

// The api re-checks chat.read and writes no audit row. This action does not send a WhatsApp message.
export const markChatRead = defineAction(
  {
    input: z.object({
      projectId: z.uuid(),
      conversationId: z.uuid(),
      readUpTo: iso,
    }),
    action: (input) => ({ action: 'chat.read', projectId: input.projectId }),
  },
  async ({ input }) =>
    apiCall(
      markChatReadResponse,
      `/projects/${input.projectId}/inbox/chats/${input.conversationId}/read`,
      { method: 'POST', body: { readUpTo: input.readUpTo } },
    ),
);

// R9: a star is the signed-in user's own flag on a chat (private, no audit row), like the read marker.
export const setChatStar = defineAction(
  {
    input: z.object({ projectId: z.uuid(), conversationId: z.uuid(), starred: z.boolean() }),
    action: (input) => ({ action: 'chat.read', projectId: input.projectId }),
  },
  async ({ input }) =>
    apiCall(
      setChatStarResponse,
      `/projects/${input.projectId}/inbox/chats/${input.conversationId}/star`,
      { method: 'POST', body: { starred: input.starred } },
    ),
);

// A chat is not a lead until a person marks it as one. `lead.mark` covers staff and the client's own users; the api checks
// it again, creates the lead (or returns the open one) and writes the audit row naming who did it.
export const markChatAsLead = defineAction(
  {
    input: z.object({ projectId: z.uuid(), conversationId: z.uuid() }),
    action: (input) => ({ action: 'lead.mark', projectId: input.projectId }),
  },
  async ({ input }) =>
    apiCall(
      markChatAsLeadResponse,
      `/projects/${input.projectId}/whatsapp/conversations/${input.conversationId}/lead`,
      { method: 'POST' },
    ),
);

// R9: delete one chat with its messages and photos. Staff only (contact.delete); the api re-checks it and writes the audit row.
export const deleteChat = defineAction(
  {
    input: z.object({ projectId: z.uuid(), conversationId: z.uuid() }),
    action: (input) => ({ action: 'contact.delete', projectId: input.projectId }),
  },
  async ({ input }) =>
    apiCall(
      deleteChatResponse,
      `/projects/${input.projectId}/inbox/chats/${input.conversationId}`,
      { method: 'DELETE' },
    ),
);

// R8: a staff reply (text, inside the 24 h window). `whatsapp.send` covers staff and the client's own users; the api checks it again, writes the audit
// row and refuses a closed window or a number that is not connected (CONFLICT with details.reason).
export const sendWhatsAppMessage = defineAction(
  {
    input: z.object({
      projectId: z.uuid(),
      conversationId: z.uuid(),
      text: z.string().max(4096),
      clientRequestId: z.uuid(),
    }),
    action: (input) => ({ action: 'whatsapp.send', projectId: input.projectId }),
  },
  async ({ input }) =>
    apiCall(
      waSendResponse,
      `/projects/${input.projectId}/whatsapp/conversations/${input.conversationId}/messages`,
      { method: 'POST', body: { text: input.text, clientRequestId: input.clientRequestId } },
    ),
);

// R8: send a failed message again (only failures that can pass).
export const retryWhatsAppMessage = defineAction(
  {
    input: z.object({ projectId: z.uuid(), messageId: z.uuid() }),
    action: (input) => ({ action: 'whatsapp.send', projectId: input.projectId }),
  },
  async ({ input }) =>
    apiCall(
      waSendResponse,
      `/projects/${input.projectId}/whatsapp/messages/${input.messageId}/retry`,
      {
        method: 'POST',
      },
    ),
);
