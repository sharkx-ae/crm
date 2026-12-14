import { describe, expect, it } from 'vitest';
import { hasMore, initialPaged, type PagedState, pagedReducer } from './paged-list.ts';

type Row = { id: string };
type State = PagedState<Row, { n: number }>;
const rows = (...ids: string[]) => ids.map((id) => ({ id }));
const run = (s: State, ...events: Parameters<typeof pagedReducer<Row, { n: number }>>[1][]) =>
  events.reduce((acc, e) => pagedReducer(acc, e), s);
const start = (): State => initialPaged<Row, { n: number }>('a');

describe('pagedReducer', () => {
  it('first page, then the next appended without duplicates', () => {
    const s = run(
      start(),
      { type: 'loaded', key: 'a', page: 1, rows: rows('1', '2'), total: 4, extra: { n: 1 } },
      { type: 'nextStarted' },
      { type: 'loaded', key: 'a', page: 2, rows: rows('2', '3'), total: 4, extra: { n: 2 } },
    );
    expect(s.rows.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(s).toMatchObject({ page: 2, status: 'ready', more: 'idle', extra: { n: 2 } });
    expect(hasMore(s)).toBe(true); // 3 of 4
  });

  it('ignores an answer for a filter that is no longer on screen', () => {
    const s = run(
      start(),
      { type: 'reset', key: 'b' },
      { type: 'loaded', key: 'a', page: 1, rows: rows('x'), total: 1, extra: { n: 0 } },
    );
    expect(s.rows).toEqual([]);
    expect(s.status).toBe('loading');
  });

  it('refresh keeps the rows on screen and replaces them with page 1', () => {
    let s = run(start(), {
      type: 'loaded',
      key: 'a',
      page: 1,
      rows: rows('1', '2'),
      total: 2,
      extra: { n: 1 },
    });
    s = run(s, { type: 'refresh' });
    expect(s.status).toBe('refreshing');
    expect(s.rows).toHaveLength(2);
    s = run(s, { type: 'loaded', key: 'a', page: 1, rows: rows('9'), total: 1, extra: { n: 1 } });
    expect(s.rows.map((r) => r.id)).toEqual(['9']);
  });

  it('a failed first page is an error screen; a failed next page keeps the rows and offers retry', () => {
    const first = run(start(), { type: 'failed', key: 'a', page: 1, error: 'boom' });
    expect(first).toMatchObject({ status: 'error', error: 'boom' });

    const loaded = run(start(), {
      type: 'loaded',
      key: 'a',
      page: 1,
      rows: rows('1'),
      total: 5,
      extra: { n: 1 },
    });
    const next = run(
      loaded,
      { type: 'nextStarted' },
      { type: 'failed', key: 'a', page: 2, error: 'x' },
    );
    expect(next).toMatchObject({ status: 'ready', more: 'error' });
    expect(next.rows).toHaveLength(1);
  });

  it('knows when there is nothing more', () => {
    const s = run(start(), {
      type: 'loaded',
      key: 'a',
      page: 1,
      rows: rows('1'),
      total: 1,
      extra: { n: 1 },
    });
    expect(hasMore(s)).toBe(false);
    expect(hasMore(start())).toBe(false);
  });
});
