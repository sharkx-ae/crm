'use server';

import { z } from 'zod';
import { iso } from '../../contracts/common.ts';
import {
  deleteChatResponse,
  markChatReadResponse,
  setChatStarResponse,
} from '../../contracts/inbox.ts';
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
