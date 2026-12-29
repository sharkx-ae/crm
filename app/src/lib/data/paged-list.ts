import { isTakenAway } from './refresh-failure.ts';

// The state of a list that loads a page at a time (leads). Pure, so the awkward cases are tested: a new filter
// while a page is still loading, a failed next page, pull to refresh, the same row arriving twice.
export type PagedState<Row, Extra> = {
  key: string;
  rows: Row[];
  page: number;
  total: number;
  /**
   * How many the total went down by while the pages were loaded. Those people may still stand among the rows, so the rows
   * can reach the total before the last ones were asked for.
   */
  gone: number;
  extra: Extra | null;
  /** `loading` = nothing to show yet; `refreshing` = showing rows, replacing them. */
  status: 'loading' | 'ready' | 'error' | 'refreshing';
  more: 'idle' | 'loading' | 'error';
  error: unknown;
};

export type PagedEvent<Row, Extra> =
  | { type: 'reset'; key: string }
  | { type: 'refresh' }
  | {
      type: 'loaded';
      key: string;
      page: number;
      rows: Row[];
      total: number;
      /** Set by a list with cursors: whether a next page exists. The count of rows cannot tell (see 'loaded' below). */
      more?: boolean;
      extra: Extra;
    }
  | { type: 'failed'; key: string; page: number; error: unknown }
  | { type: 'nextStarted' }
  | { type: 'merged'; key: string; rows: Row[]; extra: Extra };

export function initialPaged<Row, Extra>(key: string): PagedState<Row, Extra> {
  return {
    key,
    rows: [],
    page: 0,
    total: 0,
    gone: 0,
    extra: null,
    status: 'loading',
    more: 'idle',
    error: null,
  };
}

export function pagedReducer<Row extends { id: string }, Extra>(
  s: PagedState<Row, Extra>,
  e: PagedEvent<Row, Extra>,
): PagedState<Row, Extra> {
  switch (e.type) {
    case 'reset':
      return initialPaged(e.key);
    case 'refresh':
      return { ...s, status: s.rows.length ? 'refreshing' : 'loading', more: 'idle', error: null };
    case 'nextStarted':
      return { ...s, more: 'loading' };
    case 'loaded': {
      if (e.key !== s.key) return s; // a slow answer to a filter that is no longer on screen
      const seen = new Set(e.page === 1 ? [] : s.rows.map((r) => r.id));
      const fresh = e.rows.filter((r) => !seen.has(r.id) && seen.add(r.id));
      const rows = e.page === 1 ? fresh : [...s.rows, ...fresh];
      // With cursors the api says itself whether more follows. Its "total" counts only the pages, not the rows folded in
      // since (a message that arrived in an open chat), so with it the older messages could no longer be reached.
      const total = e.more === undefined ? e.total : rows.length + (e.more ? 1 : 0);
      const end = e.page > 1 && e.rows.length === 0;
      return {
        ...s,
        rows,
        page: e.page,
        gone:
          e.page === 1 || end || e.more !== undefined ? 0 : s.gone + Math.max(0, s.total - e.total),
        // Rows shift while the person scrolls, and one seen twice is dropped, so the count can end below the api's total.
        // An empty page is the end, whatever the total says: without this the list would ask for more forever.
        total: end ? s.rows.length : total,
        extra: e.extra,
        status: 'ready',
        more: 'idle',
        error: null,
      };
    }
    case 'merged': {
      // The newest page again, folded into what is shown: a row already here is replaced by its fresh copy (a tick
      // moved on), a row not here yet goes first (newest first), and the older pages the person loaded stay.
      if (e.key !== s.key || s.status === 'loading' || s.status === 'error') return s;
      const fresh = new Map(e.rows.map((r) => [r.id, r]));
      const have = new Set(s.rows.map((r) => r.id));
      const added = e.rows.filter((r) => !have.has(r.id));
      return {
        ...s,
        rows: [...added, ...s.rows.map((r) => fresh.get(r.id) ?? r)],
        total: s.total + added.length,
        extra: e.extra,
      };
    }
    case 'failed':
      if (e.key !== s.key) return s;
      if (isFailedRefresh(s, e) && isTakenAway(e.error)) {
        return { ...initialPaged<Row, Extra>(s.key), status: 'error', error: e.error }; // not for this person any more
      }
      // Any other failed refresh changes nothing on screen; the person is told by a message (M23-21), and "Retry" at the end of the
      // list stays what it is: the next page again.
      if (isFailedRefresh(s, e)) return { ...s, status: 'ready', more: 'idle', error: null };
      // A failed first page leaves an error screen; a failed next page keeps the rows and offers Retry at the end.
      return e.page === 1 && s.rows.length === 0
        ? { ...s, status: 'error', more: 'idle', error: e.error }
        : { ...s, status: s.rows.length ? 'ready' : 'error', more: 'error', error: e.error };
    default:
      return s;
  }
}

/** Page 1 failed while its rows are on screen: a pull to refresh, or the quiet refresh after a change. */
export const isFailedRefresh = <R, E>(s: PagedState<R, E>, e: { key: string; page: number }) =>
  e.key === s.key && e.page === 1 && s.rows.length > 0;

export const hasMore = <R, E>(s: PagedState<R, E>) =>
  s.status !== 'loading' && s.rows.length < s.total + s.gone;
