import { describe, expect, it } from 'vitest';
import { parseTicketsAddress, ticketsApiParams, ticketsSearch } from './tickets-url.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const base = { tab: 'open', project: '', page: 1, size: 20 } as const;

describe('ticket screens: the address', () => {
  it('opens on the home tab and drops what it does not know', () => {
    expect(parseTicketsAddress({}, 'open').filters).toEqual(base);
    expect(parseTicketsAddress({}, 'all').filters.tab).toBe('all');
    const odd = parseTicketsAddress(
      { status: 'closed', project: 'x', page: '-1', size: '7', ticket: '1; drop' },
      'open',
    );
    expect(odd).toEqual({ filters: base, ticketId: '', ticketProject: '' });
  });

  it('writes and reads back the same state', () => {
    const f = { tab: 'all', project: A, page: 3, size: 50 } as const;
    const search = ticketsSearch(f, 'open', {}, { id: B, projectId: A });
    const back = parseTicketsAddress(Object.fromEntries(new URLSearchParams(search)), 'open');
    expect(back).toEqual({ filters: f, ticketId: B, ticketProject: A });
  });

  it('a new tab, project or size starts at page 1; closing a ticket keeps the page', () => {
    const on3 = { ...base, page: 3 };
    expect(ticketsSearch(on3, 'open', { tab: 'resolved' })).toBe('?status=resolved');
    expect(ticketsSearch(on3, 'open', { project: A })).toBe(`?project=${A}`);
    expect(ticketsSearch(on3, 'open')).toBe('?page=3');
    expect(ticketsSearch(base, 'open')).toBe('');
  });

  it('asks the api for every project only when none is named, and sends no status for All', () => {
    expect(ticketsApiParams('', { ...base, tab: 'all' }).toString()).toBe('page=1&limit=20');
    expect(ticketsApiParams(A, base).toString()).toBe(`page=1&limit=20&projectId=${A}&status=open`);
  });
});
