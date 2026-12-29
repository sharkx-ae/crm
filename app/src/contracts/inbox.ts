// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso } from './common.ts';
import { waChatMessage, waChatSummary, waNumber } from './whatsapp.ts';

// F3c inbox (plan §5). Additive only: F3b's chat shapes stay unchanged.
// Same shape for staff and client. Nothing here is staff-only.

// R9: `recent` = a message in the last 7 days; `starred` = the chats this user starred.
export const inboxTab = z.enum(['unread', 'all', 'recent', 'starred']);
const cursor = z.string().min(1).max(200);

// .extend keeps .strict() from waChatSummary (an extra key must fail).
export const inboxChat = waChatSummary.extend({
  contactPhoneDisplay: z.string(),
  unreadCount: z.number().int().min(0),
  /** R9: this user starred the chat (a per-user flag, like the read marker). */
  starred: z.boolean(),
});

export const inboxNumber = waNumber.extend({ unreadChats: z.number().int().min(0) });

export const inboxSummary = z.object({
  numbers: z.array(inboxNumber),
  unreadChats: z.number().int().min(0),
  totalChats: z.number().int().min(0),
  servedAt: iso,
});

export const inboxChatsQuery = z.object({
  tab: inboxTab.default('all'),
  numberId: z.uuid().optional(),
  q: z.string().trim().min(2).max(80).optional(),
  cursor: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

export const inboxChatsPage = z.object({
  chats: z.array(inboxChat),
  nextCursor: z.string().nullable(),
});

export const inboxMessagesQuery = z.object({
  before: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const inboxThreadPage = z.object({
  chat: inboxChat,
  messages: z.array(waChatMessage),
  nextCursor: z.string().nullable(),
});

// R9: star or unstar a chat for the signed-in user; delete a chat (staff only).
export const setChatStarRequest = z.object({ starred: z.boolean() });
export const setChatStarResponse = z.object({ starred: z.boolean() });
// A chat is not a lead until a person marks it as one; `created` is false when the contact already had an open lead.
export const markChatAsLeadResponse = z.object({ leadId: z.uuid(), created: z.boolean() });
export const deleteChatResponse = z.object({
  deleted: z.literal(true),
  messages: z.number().int().min(0),
  photos: z.number().int().min(0),
});

export const markChatReadRequest = z.object({ readUpTo: iso });
export const markChatReadResponse = z.object({ readUpTo: iso });

export type InboxTab = z.infer<typeof inboxTab>;
export type InboxChat = z.infer<typeof inboxChat>;
export type InboxNumber = z.infer<typeof inboxNumber>;
export type InboxSummary = z.infer<typeof inboxSummary>;
export type InboxChatsQuery = z.infer<typeof inboxChatsQuery>;
export type InboxChatsPage = z.infer<typeof inboxChatsPage>;
export type InboxMessagesQuery = z.infer<typeof inboxMessagesQuery>;
export type InboxThreadPage = z.infer<typeof inboxThreadPage>;
export type SetChatStarRequest = z.infer<typeof setChatStarRequest>;
export type SetChatStarResponse = z.infer<typeof setChatStarResponse>;
export type MarkChatAsLeadResponse = z.infer<typeof markChatAsLeadResponse>;
export type DeleteChatResponse = z.infer<typeof deleteChatResponse>;
export type MarkChatReadRequest = z.infer<typeof markChatReadRequest>;
export type MarkChatReadResponse = z.infer<typeof markChatReadResponse>;
