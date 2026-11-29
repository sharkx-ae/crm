import { describe, expect, it } from 'vitest';
import { DEFAULT_INBOX_URL, inboxSearch, parseInboxUrl } from './url.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('parseInboxUrl', () => {
  it('reads tab, n, c and d; ignores q', () => {
    expect(parseInboxUrl({ tab: 'unread', n: A, c: B, d: '1', q: 'secret name' })).toEqual({
      tab: 'unread',
      numberId: A,
      conversationId: B,
      details: true,
    });
  });

  it('drops bad values', () => {
    expect(parseInboxUrl({ tab: 'starred', n: 'not-uuid', c: 'x', d: 'yes' })).toEqual(
      DEFAULT_INBOX_URL,
    );
  });

  it('defaults when empty', () => {
    expect(parseInboxUrl({})).toEqual(DEFAULT_INBOX_URL);
  });
});

describe('inboxSearch', () => {
  it('omits defaults and never writes q', () => {
    expect(inboxSearch(DEFAULT_INBOX_URL)).toBe('');
    expect(inboxSearch({ ...DEFAULT_INBOX_URL, tab: 'unread', numberId: A })).toBe(
      `?tab=unread&n=${A}`,
    );
  });

  it('carries conversation and details', () => {
    expect(inboxSearch(DEFAULT_INBOX_URL, { conversationId: B, details: true })).toBe(
      `?c=${B}&d=1`,
    );
  });

  it('clearing the conversation also clears details', () => {
    const open = {
      tab: 'unread' as const,
      numberId: A,
      conversationId: B,
      details: true,
    };
    expect(inboxSearch(open, { conversationId: null })).toBe(`?tab=unread&n=${A}`);
  });
});
