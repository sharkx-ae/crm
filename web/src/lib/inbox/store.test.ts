import { describe, expect, it } from 'vitest';
import type { InboxChat, InboxSummary } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { inboxReducer, inboxViewKey, initialInboxState } from './store.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const NUM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NUM2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const T1 = '2026-06-01T00:00:00.000Z';
const T2 = '2026-06-02T00:00:00.000Z';
const T3 = '2026-06-03T00:00:00.000Z';

function chat(id: string, at: string, unread = 1, numberId = NUM): InboxChat {
  return {
    conversationId: id,
    numberId,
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
    starred: false,
  };
}

function message(id: string, ts: string): WaChatMessage {
  return { id, direction: 'in', origin: 'customer', type: 'text', text: 'hi', ts };
}

function summary(unreadChats: number): InboxSummary {
  return {
    numbers: [
      {
        id: NUM,
        phoneE164: '+971501111111',
        label: 'Main',
        syncState: 'none',
        syncPct: 0,
        onboardedAt: T2,
        health: 'connected',
        healthReason: null,
        needsReconnect: false,
        unreadChats,
      },
    ],
    unreadChats,
    totalChats: 5,
    servedAt: T2,
  };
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
      viewKey: inboxViewKey('unread', null, ''),
      chats: [chat(A, T2), chat(B, T1)],
    };
    const stuck = inboxReducer(open, {
      type: 'snapshot',
      payload: { servedAt: T3, chats: { chats: [chat(B, T1, 2)], nextCursor: null } },
    });
    expect(stuck.chats.map((c) => c.conversationId)).toEqual([B, A]);
    const cleared = inboxReducer(stuck, { type: 'view', tab: 'all' });
    expect(cleared.chats).toEqual([]);
    expect(cleared.listLoading).toBe(true);
    expect(cleared.openId).toBe(A);
  });

  it('Unread tab snapshot shows the unread rows (not an empty caught-up state)', () => {
    const all = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: {
        servedAt: T1,
        summary: summary(3),
        chats: {
          chats: [chat(A, T2, 1), chat(B, T1, 0), chat(C, T1, 2)],
          nextCursor: null,
        },
      },
    });
    const loading = inboxReducer(all, { type: 'view', tab: 'unread' });
    expect(loading.listLoading).toBe(true);
    expect(loading.chats).toEqual([]);
    const unreadRows = [chat(A, T2, 1), chat(C, T1, 2)];
    const filled = inboxReducer(loading, {
      type: 'snapshot',
      forView: inboxViewKey('unread', null, ''),
      payload: {
        servedAt: T2,
        summary: summary(3),
        chats: { chats: unreadRows, nextCursor: null },
      },
    });
    expect(filled.listLoading).toBe(false);
    expect(filled.chats).toHaveLength(2);
    expect(filled.chats.map((c) => c.conversationId)).toEqual([A, C]);
    expect(filled.summary?.unreadChats).toBe(3);
  });

  it('chip click filters via a matching snapshot', () => {
    const start = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: {
        servedAt: T1,
        chats: {
          chats: [chat(A, T2, 1, NUM), chat(B, T1, 1, NUM2)],
          nextCursor: null,
        },
      },
    });
    const loading = inboxReducer(start, { type: 'view', numberId: NUM2 });
    expect(loading.listLoading).toBe(true);
    const filtered = inboxReducer(loading, {
      type: 'snapshot',
      forView: inboxViewKey('all', NUM2, ''),
      payload: {
        servedAt: T2,
        chats: { chats: [chat(B, T1, 1, NUM2)], nextCursor: null },
      },
    });
    expect(filtered.chats.map((c) => c.conversationId)).toEqual([B]);
    expect(filtered.listLoading).toBe(false);
  });

  it('rapid tab switches: only the latest viewKey snapshot wins', () => {
    let state = inboxReducer(initialInboxState, {
      type: 'snapshot',
      payload: {
        servedAt: T1,
        chats: { chats: [chat(A, T1)], nextCursor: null },
      },
    });
    state = inboxReducer(state, { type: 'view', tab: 'unread' });
    const unreadKey = state.viewKey;
    state = inboxReducer(state, { type: 'view', tab: 'all' });
    const allKey = state.viewKey;
    // Late unread response must not overwrite all.
    state = inboxReducer(state, {
      type: 'snapshot',
      forView: unreadKey,
      payload: {
        servedAt: T2,
        chats: { chats: [chat(B, T2, 2)], nextCursor: null },
      },
    });
    expect(state.chats).toEqual([]);
    expect(state.listLoading).toBe(true);
    state = inboxReducer(state, {
      type: 'snapshot',
      forView: allKey,
      payload: {
        servedAt: T3,
        chats: { chats: [chat(A, T3), chat(C, T2)], nextCursor: null },
      },
    });
    expect(state.listLoading).toBe(false);
    expect(state.chats.map((c) => c.conversationId)).toEqual([A, C]);
  });

  it('ignores a poll for an old view key', () => {
    const current = inboxReducer(
      {
        ...initialInboxState,
        tab: 'unread',
        viewKey: inboxViewKey('unread', null, ''),
        listLoading: true,
      },
      {
        type: 'snapshot',
        forView: inboxViewKey('all', null, ''),
        payload: {
          servedAt: T2,
          chats: { chats: [chat(A, T2)], nextCursor: null },
        },
      },
    );
    expect(current.chats).toEqual([]);
    expect(current.listLoading).toBe(true);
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
        summary: summary(2),
        chats: [chat(A, T2, 3)],
      },
      { type: 'read', conversationId: A },
    );
    expect(read.chats[0]?.unreadCount).toBe(0);
    expect(read.summary?.unreadChats).toBe(1);
    expect(read.summary?.numbers[0]?.unreadChats).toBe(1);
  });
});

describe('R9 star and removed', () => {
  const base = (tab: 'all' | 'starred', openId: string | null = null) => ({
    ...initialInboxState,
    tab,
    openId,
    chats: [chat('c1', T1), chat('c2', T2)],
  });

  it('star flips the flag at once', () => {
    const next = inboxReducer(base('all'), { type: 'star', conversationId: 'c1', starred: true });
    expect(next.chats.find((c) => c.conversationId === 'c1')?.starred).toBe(true);
    expect(next.chats.find((c) => c.conversationId === 'c2')?.starred).toBe(false);
  });

  it('unstarring on the Starred tab drops the row, unless that chat is open', () => {
    const dropped = inboxReducer(base('starred'), {
      type: 'star',
      conversationId: 'c1',
      starred: false,
    });
    expect(dropped.chats.map((c) => c.conversationId)).toEqual(['c2']);
    const kept = inboxReducer(base('starred', 'c1'), {
      type: 'star',
      conversationId: 'c1',
      starred: false,
    });
    expect(kept.chats.map((c) => c.conversationId)).toEqual(['c1', 'c2']);
  });

  it('removed takes the chat out of the list and closes the thread if it was open', () => {
    const next = inboxReducer(base('all', 'c1'), { type: 'removed', conversationId: 'c1' });
    expect(next.chats.map((c) => c.conversationId)).toEqual(['c2']);
    expect(next.openId).toBeNull();
    expect(next.messages).toEqual([]);
  });
});
