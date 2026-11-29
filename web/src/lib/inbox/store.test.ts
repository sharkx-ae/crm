import { describe, expect, it } from 'vitest';
import type { InboxChat } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { inboxReducer, initialInboxState } from './store.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const T1 = '2026-06-01T00:00:00.000Z';
const T2 = '2026-06-02T00:00:00.000Z';
const T3 = '2026-06-03T00:00:00.000Z';

function chat(id: string, at: string, unread = 1): InboxChat {
  return {
    conversationId: id,
    numberId: A,
    numberLabel: 'Main',
    contactId: id,
    contactName: 'Ada',
    contactPhone: '+971501111111',
    contactPhoneDisplay: '+971 50 111 1111',
    lastMessageAt: at,
    lastInboundAt: at,
    lastOutboundAt: null,
    lastPreview: 'hi',
    lastType: 'text',
    lead: null,
    numberHealth: 'connected',
    unreadCount: unread,
  };
}

function message(id: string, ts: string): WaChatMessage {
  return { id, direction: 'in', origin: 'customer', type: 'text', text: 'hi', ts };
}

describe('inbox store', () => {
  it('ignores a snapshot older than the one it has', () => {
    const current = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: { servedAt: T2, chats: { chats: [chat(A, T2)], nextCursor: null } },
    });
    const next = inboxReducer(current, {
      type: 'snapshot',
      payload: { servedAt: T1, chats: { chats: [chat(B, T1)], nextCursor: null } },
    });
    expect(next.chats.map((c) => c.conversationId)).toEqual([A]);
  });

  it('keeps older pages and drops a chat that moved into the new head', () => {
    const loaded = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: {
        servedAt: T2,
        chats: { chats: [chat(B, T2), chat(C, T1)], nextCursor: null },
      },
    });
    const next = inboxReducer(loaded, {
      type: 'snapshot',
      payload: {
        servedAt: T3,
        chats: { chats: [chat(C, T3), chat(B, T2)], nextCursor: null },
      },
    });
    expect(next.chats.map((c) => c.conversationId)).toEqual([C, B]);
  });

  it('keeps the open unread row until the tab, chip or search changes', () => {
    const open = {
      ...initialInboxState,
      tab: 'unread' as const,
      openId: A,
      chats: [chat(A, T2), chat(B, T1)],
    };
    const stuck = inboxReducer(open, {
      type: 'snapshot',
      payload: { servedAt: T3, chats: { chats: [chat(B, T1, 2)], nextCursor: null } },
    });
    expect(stuck.chats.map((c) => c.conversationId)).toEqual([B, A]);
    const cleared = inboxReducer(stuck, { type: 'view', tab: 'all' });
    expect(cleared.chats).toEqual([]);
    expect(cleared.openId).toBe(A);
  });

  it('appends live messages and reloads when a poll overlaps nothing', () => {
    const first = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: {
        servedAt: T1,
        thread: { chat: chat(A, T1), messages: [message(B, T2), message(A, T1)], nextCursor: null },
      },
    });
    expect(first.messages.map((m) => m.id)).toEqual([A, B]);
    const live = inboxReducer(first, {
      type: 'snapshot',
      payload: {
        servedAt: T2,
        thread: { chat: chat(A, T3), messages: [message(C, T3), message(B, T2)], nextCursor: null },
      },
    });
    expect(live.messages.map((m) => m.id)).toEqual([A, B, C]);
    const burst = inboxReducer(live, {
      type: 'snapshot',
      payload: {
        servedAt: T3,
        thread: {
          chat: chat(A, T3),
          messages: [message('44444444-4444-4444-8444-444444444444', T3)],
          nextCursor: null,
        },
      },
    });
    expect(burst.messages.map((m) => m.id)).toEqual(['44444444-4444-4444-8444-444444444444']);
  });

  it('prepends an older message page and marks a chat read', () => {
    const start = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: {
        servedAt: T2,
        thread: { chat: chat(A, T2), messages: [message(B, T2)], nextCursor: 'next' },
      },
    });
    const older = inboxReducer(start, {
      type: 'older-messages',
      page: { chat: chat(A, T2), messages: [message(A, T1)], nextCursor: null },
    });
    expect(older.messages.map((m) => m.id)).toEqual([A, B]);
    const read = inboxReducer(
      {
        ...older,
        summary: {
          numbers: [
            {
              id: A,
              phoneE164: '+971501111111',
              label: 'Main',
              syncState: 'none',
              syncPct: 0,
              onboardedAt: T2,
              health: 'connected',
              healthReason: null,
              needsReconnect: false,
              unreadChats: 2,
            },
          ],
          unreadChats: 2,
          totalChats: 1,
          servedAt: T2,
        },
        chats: [chat(A, T2, 3)],
      },
      { type: 'read', conversationId: A },
    );
    expect(read.chats[0]?.unreadCount).toBe(0);
    expect(read.summary?.unreadChats).toBe(1);
    expect(read.summary?.numbers[0]?.unreadChats).toBe(1);
  });
});
