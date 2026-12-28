import { describe, expect, it } from 'vitest';
import {
  hasMore,
  initialPaged,
  isFailedRefresh,
  type PagedState,
  pagedReducer,
} from './paged-list.ts';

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

  it('rows that shifted: an empty page ends the list even when the total says there is more', () => {
    const s = run(
      start(),
      { type: 'loaded', key: 'a', page: 1, rows: rows('1', '2'), total: 4, extra: { n: 1 } },
      { type: 'loaded', key: 'a', page: 2, rows: rows('2', '3'), total: 4, extra: { n: 1 } },
      { type: 'loaded', key: 'a', page: 3, rows: [], total: 4, extra: { n: 1 } },
    );
    expect(s.rows).toHaveLength(3);
    expect(hasMore(s)).toBe(false);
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

  it('a failed refresh keeps the rows and the pages, and is not a failed next page', () => {
    const loaded = run(
      start(),
      { type: 'loaded', key: 'a', page: 1, rows: rows('1'), total: 5, extra: { n: 1 } },
      { type: 'loaded', key: 'a', page: 2, rows: rows('2'), total: 5, extra: { n: 1 } },
    );
    const s = run(
      loaded,
      { type: 'refresh' },
      { type: 'failed', key: 'a', page: 1, error: 'offline' },
    );
    expect(s).toEqual(loaded); // "Retry" at the end would ask for page 3 and look as if the refresh had worked
    expect(isFailedRefresh(loaded, { key: 'a', page: 1 })).toBe(true);
    expect(isFailedRefresh(loaded, { key: 'a', page: 3 })).toBe(false);
    expect(isFailedRefresh(loaded, { key: 'b', page: 1 })).toBe(false);
    expect(isFailedRefresh(start(), { key: 'a', page: 1 })).toBe(false);
  });

  it('a list with cursors: rows folded in meanwhile do not hide the older pages, and the last page ends it', () => {
    const chat = run(
      start(),
      {
        type: 'loaded',
        key: 'a',
        page: 1,
        rows: rows('9', '8'),
        total: 3,
        more: true,
        extra: { n: 1 },
      },
      { type: 'merged', key: 'a', rows: rows('11', '10', '9'), extra: { n: 1 } },
      {
        type: 'loaded',
        key: 'a',
        page: 2,
        rows: rows('7', '6'),
        total: 5,
        more: true,
        extra: { n: 1 },
      },
    );
    expect(chat.rows).toHaveLength(6); // more than the 5 the pages count
    expect(hasMore(chat)).toBe(true);
    // The other way round: a row seen twice makes the list shorter than the count, and there is no page 3.
    const end = run(
      start(),
      {
        type: 'loaded',
        key: 'a',
        page: 1,
        rows: rows('3', '2'),
        total: 3,
        more: true,
        extra: { n: 1 },
      },
      {
        type: 'loaded',
        key: 'a',
        page: 2,
        rows: rows('2', '1'),
        total: 4,
        more: false,
        extra: { n: 1 },
      },
    );
    expect(hasMore(end)).toBe(false);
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

  it('merged: a fresh copy replaces a row, a new row goes first, and the older pages stay', () => {
    type R = { id: string; v: number };
    const at = (id: string, v: number): R => ({ id, v });
    const s0 = run(start() as unknown as PagedState<R, { n: number }>) as PagedState<
      R,
      { n: number }
    >;
    const loaded = pagedReducer<R, { n: number }>(s0, {
      type: 'loaded',
      key: 'a',
      page: 1,
      rows: [at('3', 1), at('2', 1)],
      total: 3,
      extra: { n: 1 },
    });
    const more = pagedReducer<R, { n: number }>(loaded, {
      type: 'loaded',
      key: 'a',
      page: 2,
      rows: [at('1', 1)],
      total: 3,
      extra: { n: 1 },
    });
    const merged = pagedReducer<R, { n: number }>(more, {
      type: 'merged',
      key: 'a',
      rows: [at('4', 1), at('3', 2)],
      extra: { n: 9 },
    });
    expect(merged.rows).toEqual([at('4', 1), at('3', 2), at('2', 1), at('1', 1)]);
    expect(merged).toMatchObject({ page: 2, total: 4, status: 'ready', extra: { n: 9 } });
  });

  it('merged is ignored for another key and while nothing has loaded', () => {
    const loading = start();
    expect(
      pagedReducer(loading, { type: 'merged', key: 'a', rows: rows('1'), extra: { n: 1 } }),
    ).toBe(loading);
    const ready = run(start(), {
      type: 'loaded',
      key: 'a',
      page: 1,
      rows: rows('1'),
      total: 1,
      extra: { n: 1 },
    });
    expect(
      pagedReducer(ready, { type: 'merged', key: 'b', rows: rows('2'), extra: { n: 2 } }),
    ).toBe(ready);
  });
});

// The hook cannot be rendered here: check that a failed refresh is told, by the same rule the list follows (M23-21).
describe('usePagedList', () => {
  it('says that a refresh failed, but only while the list is still open', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/lib/data/use-paged-list.ts', 'utf8');
    expect(src).toMatch(
      /!told && stillOpen\(\) && isFailedRefresh\(stateRef\.current, \{ key: k, page \}\)\) \{\s*toast\(t\('states\.error\.refreshFailed'\), 'error'\)/,
    );
  });
});
