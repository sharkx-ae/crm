import { z } from 'zod';
import { inboxTab } from '../../contracts/inbox.ts';

// Address state for the inbox. `q` stays in client state only (plan D7) — never in the URL.
export type InboxUrlState = {
  tab: 'all' | 'unread';
  numberId: string | null;
  conversationId: string | null;
  details: boolean;
};

export const DEFAULT_INBOX_URL: InboxUrlState = {
  tab: 'all',
  numberId: null,
  conversationId: null,
  details: false,
};

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Reads `tab`, `n`, `c`, `d` from the address. Bad values are dropped, never an error page.
 * `q` is ignored even if present.
 */
export function parseInboxUrl(raw: Raw): InboxUrlState {
  const tabRaw = first(raw.tab);
  const tabParsed = inboxTab.safeParse(tabRaw);
  const n = first(raw.n);
  const c = first(raw.c);
  const d = first(raw.d);
  return {
    tab: tabParsed.success ? tabParsed.data : DEFAULT_INBOX_URL.tab,
    numberId: z.uuid().safeParse(n).success ? (n as string) : null,
    conversationId: z.uuid().safeParse(c).success ? (c as string) : null,
    details: d === '1',
  };
}

/**
 * Builds the query string for `current` with `change` applied. Defaults are left out.
 * Opening a conversation or details keeps the other params; clearing `conversationId` also clears details.
 */
export function inboxSearch(current: InboxUrlState, change: Partial<InboxUrlState> = {}): string {
  const next: InboxUrlState = { ...current, ...change };
  if (change.conversationId === null) next.details = false;
  const params = new URLSearchParams();
  if (next.tab !== 'all') params.set('tab', next.tab);
  if (next.numberId) params.set('n', next.numberId);
  if (next.conversationId) params.set('c', next.conversationId);
  if (next.details) params.set('d', '1');
  const text = params.toString();
  return text ? `?${text}` : '';
}
