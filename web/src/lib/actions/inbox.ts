'use server';

import { z } from 'zod';
import { iso } from '../../contracts/common.ts';
import { markChatReadResponse } from '../../contracts/inbox.ts';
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
