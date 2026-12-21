// Server-only reads for the inbox. The browser never calls the api.
import {
  type InboxChatsPage,
  type InboxTab,
  type InboxSummary,
  type InboxThreadPage,
  inboxChatsPage,
  inboxSummary,
  inboxThreadPage,
} from '../../contracts/inbox.ts';
import { apiCall } from '../api/client.ts';
import { ApiError } from '../api/error.ts';

export type InboxListQuery = {
  tab?: InboxTab;
  numberId?: string;
  q?: string;
  cursor?: string;
  before?: string;
  limit?: number;
};

function queryString(query: InboxListQuery, cursorKey: 'cursor' | 'before'): string {
  const params = new URLSearchParams();
  if (query.tab) params.set('tab', query.tab);
  if (query.numberId) params.set('numberId', query.numberId);
  if (query.q) params.set('q', query.q);
  const cursor = cursorKey === 'before' ? query.before : query.cursor;
  if (cursor) params.set(cursorKey, cursor);
  if (query.limit) params.set('limit', String(query.limit));
  const text = params.toString();
  return text ? `?${text}` : '';
}

export async function getInboxSummary(projectId: string): Promise<InboxSummary> {
  return apiCall(inboxSummary, `/projects/${projectId}/inbox/summary`);
}

export async function getInboxChats(
  projectId: string,
  query: InboxListQuery = {},
): Promise<InboxChatsPage> {
  return apiCall(
    inboxChatsPage,
    `/projects/${projectId}/inbox/chats${queryString(query, 'cursor')}`,
  );
}

/** Null when the chat is gone or not this client's. */
export async function getInboxThread(
  projectId: string,
  conversationId: string,
  query: InboxListQuery = {},
): Promise<InboxThreadPage | null> {
  try {
    return await apiCall(
      inboxThreadPage,
      `/projects/${projectId}/inbox/chats/${conversationId}/messages${queryString(query, 'before')}`,
    );
  } catch (err) {
    if (err instanceof ApiError && (err.code === 'NOT_FOUND' || err.code === 'VALIDATION'))
      return null;
    throw err;
  }
}
