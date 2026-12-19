// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { describe, expect, it } from 'vitest';
import { inboxChat, inboxChatsQuery, inboxThreadPage, markChatReadRequest } from './inbox.ts';

const U = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-11-28T10:00:00.000Z';

const chat = {
  conversationId: U,
  numberId: U,
  numberLabel: null,
  contactId: U,
  contactName: 'Lina',
  contactPhone: '+971501234567',
  contactPhoneDisplay: '+971 50 123 4567',
  lastMessageAt: NOW,
  lastInboundAt: NOW,
  lastOutboundAt: null,
  lastPreview: 'Hello',
  lastType: 'text',
  lead: null,
  numberHealth: 'connected',
  unreadCount: 2,
  starred: false,
};

describe('inbox contracts', () => {
  it('inboxChat stays strict: an extra key fails', () => {
    expect(inboxChat.safeParse(chat).success).toBe(true);
    for (const extra of ['ownerId', 'stageId', 'notes', 'waMessageId', 'wabaId', 'lastReadAt']) {
      expect(inboxChat.safeParse({ ...chat, [extra]: 'x' }).success, extra).toBe(false);
    }
  });

  it('a page of chats rejects a message that carries a wamid', () => {
    const page = inboxThreadPage.safeParse({
      chat,
      messages: [
        {
          id: U,
          direction: 'in',
          origin: 'customer',
          type: 'text',
          text: 'hi',
          ts: NOW,
          waMessageId: 'wamid.x',
        },
      ],
      nextCursor: null,
    });
    expect(page.success).toBe(false);
  });

  it('query defaults and caps', () => {
    expect(inboxChatsQuery.parse({})).toMatchObject({ tab: 'all', limit: 30 });
    expect(inboxChatsQuery.safeParse({ limit: '51' }).success).toBe(false);
    expect(inboxChatsQuery.safeParse({ q: 'a' }).success).toBe(false);
    expect(inboxChatsQuery.safeParse({ q: 'ab' }).success).toBe(true);
  });

  it('mark read takes an instant', () => {
    expect(markChatReadRequest.parse({ readUpTo: NOW })).toEqual({ readUpTo: NOW });
    expect(markChatReadRequest.safeParse({ readUpTo: 'yesterday' }).success).toBe(false);
  });
});
