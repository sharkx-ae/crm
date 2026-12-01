import { z } from 'zod';
import { iso } from '../../contracts/common.ts';
import { inboxChatsPage, inboxSummary, inboxTab, inboxThreadPage } from '../../contracts/inbox.ts';

// The browser posts these. `q` stays in the body, never in the page address.
const chatFields = {
  tab: inboxTab.optional(),
  numberId: z.uuid().optional(),
  q: z.string().trim().min(2).max(80).optional(),
};

export const inboxPollBody = z.object({
  parts: z
    .array(z.enum(['summary', 'chats', 'thread']))
    .min(1)
    .max(3),
  conversationId: z.uuid().optional(),
  ...chatFields,
});

export const inboxMoreBody = z
  .object({
    kind: z.enum(['chats', 'messages']),
    cursor: z.string().min(1).max(200),
    conversationId: z.uuid().optional(),
    ...chatFields,
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'messages' && !value.conversationId) {
      ctx.addIssue({ code: 'custom', path: ['conversationId'] });
    }
  });

export const inboxPollResponse = z.object({
  servedAt: iso,
  summary: inboxSummary.optional(),
  chats: inboxChatsPage.optional(),
  thread: inboxThreadPage.optional(),
  threadGone: z.boolean().optional(),
});

export type InboxPollBody = z.infer<typeof inboxPollBody>;
export type InboxMoreBody = z.infer<typeof inboxMoreBody>;
export type InboxPollResponse = z.infer<typeof inboxPollResponse>;
