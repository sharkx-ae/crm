import type {
  InboxChat,
  InboxChatsPage,
  InboxSummary,
  InboxTab,
  InboxThreadPage,
} from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import type { InboxPollResponse } from './poll-schema.ts';

/** Stable key for the list filter (tab + number chip + search). Polls for another key are ignored. */
export function inboxViewKey(tab: InboxTab, numberId: string | null, q: string): string {
  return `${tab}|${numberId ?? ''}|${q}`;
}

export type InboxState = {
  servedAt: string | null;
  summary: InboxSummary | null;
  chats: InboxChat[];
  tab: InboxTab;
  numberId: string | null;
  q: string;
  openId: string | null;
  messages: WaChatMessage[];
  threadGone: boolean;
  /** True while the list is waiting for a snapshot after a tab/chip/search change. */
  listLoading: boolean;
  viewKey: string;
};

export const initialInboxState: InboxState = {
  servedAt: null,
  summary: null,
  chats: [],
  tab: 'all',
  numberId: null,
  q: '',
  openId: null,
  messages: [],
  threadGone: false,
  listLoading: false,
  viewKey: inboxViewKey('all', null, ''),
};

export type InboxEvent =
  | { type: 'snapshot'; payload: InboxPollResponse; forView?: string }
  | { type: 'older-chats'; page: InboxChatsPage }
  | { type: 'older-messages'; page: InboxThreadPage }
  | { type: 'read'; conversationId: string }
  | { type: 'star'; conversationId: string; starred: boolean }
  | { type: 'removed'; conversationId: string }
  | {
      type: 'view';
      tab?: InboxTab;
      numberId?: string | null;
      q?: string;
      openId?: string | null;
    };

function olderChat(a: InboxChat, b: InboxChat): boolean {
  const at = a.lastMessageAt ?? '';
  const bt = b.lastMessageAt ?? '';
  if (at !== bt) return at < bt;
  return a.conversationId < b.conversationId;
}

function mergeChats(
  previous: InboxChat[],
  page: InboxChat[],
  stickyId: string | null,
): InboxChat[] {
  if (page.length === 0)
    return stickyId ? previous.filter((c) => c.conversationId === stickyId) : [];
  const pageIds = new Set(page.map((c) => c.conversationId));
  const tail = page.at(-1);
  const kept = previous.filter((c) => tail && !pageIds.has(c.conversationId) && olderChat(c, tail));
  const merged = [...page, ...kept];
  if (stickyId && !merged.some((c) => c.conversationId === stickyId)) {
    const stuck = previous.find((c) => c.conversationId === stickyId);
    if (stuck) merged.push(stuck);
  }
  return merged;
}

function mergeThread(existing: WaChatMessage[], newestFirst: WaChatMessage[]): WaChatMessage[] {
  if (existing.length === 0) return [...newestFirst].reverse();
  const ids = new Set(existing.map((m) => m.id));
  if (!newestFirst.some((m) => ids.has(m.id))) return [...newestFirst].reverse();
  const fresh = newestFirst.filter((m) => !ids.has(m.id));
  // A message already shown can change (R8 delivery ticks, R7 photo ready): the newest page wins for the ids it carries.
  const latest = new Map(newestFirst.map((m) => [m.id, m]));
  return [...existing.map((m) => latest.get(m.id) ?? m), ...fresh.reverse()];
}

function applyRead(summary: InboxSummary | null, chat: InboxChat | undefined): InboxSummary | null {
  if (!summary || !chat || chat.unreadCount <= 0) return summary;
  return {
    ...summary,
    unreadChats: Math.max(0, summary.unreadChats - 1),
    numbers: summary.numbers.map((number) =>
      number.id === chat.numberId
        ? { ...number, unreadChats: Math.max(0, number.unreadChats - 1) }
        : number,
    ),
  };
}

export function inboxReducer(state: InboxState, event: InboxEvent): InboxState {
  if (event.type === 'view') {
    const tab = event.tab ?? state.tab;
    const numberId = event.numberId === undefined ? state.numberId : event.numberId;
    const q = event.q ?? state.q;
    const openId = event.openId === undefined ? state.openId : event.openId;
    const viewKey = inboxViewKey(tab, numberId, q);
    const listChanged = viewKey !== state.viewKey;
    return {
      ...state,
      tab,
      numberId,
      q,
      openId,
      viewKey,
      messages: openId === state.openId ? state.messages : [],
      threadGone: openId === state.openId ? state.threadGone : false,
      // Clear stale rows and show a loading skeleton until the matching snapshot arrives.
      chats: listChanged ? [] : state.chats,
      listLoading: listChanged ? true : state.listLoading,
    };
  }

  if (event.type === 'read') {
    const current = state.chats.find((c) => c.conversationId === event.conversationId);
    return {
      ...state,
      summary: applyRead(state.summary, current),
      chats: state.chats.map((c) =>
        c.conversationId === event.conversationId ? { ...c, unreadCount: 0 } : c,
      ),
    };
  }

  // R9: the star flips at once; the Starred tab drops an unstarred chat unless it is the one open.
  if (event.type === 'star') {
    const dropped =
      state.tab === 'starred' && !event.starred && event.conversationId !== state.openId;
    return {
      ...state,
      chats: state.chats
        .map((c) =>
          c.conversationId === event.conversationId ? { ...c, starred: event.starred } : c,
        )
        .filter((c) => !(dropped && c.conversationId === event.conversationId)),
    };
  }

  // R9: a deleted chat leaves the list and, if it was open, the thread.
  if (event.type === 'removed') {
    const gone = state.chats.find((c) => c.conversationId === event.conversationId);
    return {
      ...state,
      summary: applyRead(state.summary, gone),
      chats: state.chats.filter((c) => c.conversationId !== event.conversationId),
      ...(state.openId === event.conversationId ? { openId: null, messages: [] } : {}),
    };
  }

  if (event.type === 'older-chats') {
    const ids = new Set(state.chats.map((c) => c.conversationId));
    const extra = event.page.chats.filter((c) => !ids.has(c.conversationId));
    return { ...state, chats: [...state.chats, ...extra] };
  }

  if (event.type === 'older-messages') {
    const ids = new Set(state.messages.map((m) => m.id));
    const extra = event.page.messages.filter((m) => !ids.has(m.id)).reverse();
    return { ...state, messages: [...extra, ...state.messages] };
  }

  const payload = event.payload;
  // A poll/response for a previous tab/chip/search must not overwrite the current view.
  if (event.forView !== undefined && event.forView !== state.viewKey) return state;
  if (state.servedAt && payload.servedAt < state.servedAt) return state;
  const sticky = state.tab === 'unread' || state.tab === 'starred' ? state.openId : null;
  const chats = payload.chats
    ? mergeChats(state.listLoading ? [] : state.chats, payload.chats.chats, sticky)
    : state.chats;
  const messages = payload.thread
    ? mergeThread(state.messages, payload.thread.messages)
    : payload.threadGone
      ? []
      : state.messages;
  return {
    ...state,
    servedAt: payload.servedAt,
    summary: payload.summary ?? state.summary,
    chats,
    messages,
    threadGone: payload.threadGone ?? false,
    listLoading: payload.chats ? false : state.listLoading,
  };
}
