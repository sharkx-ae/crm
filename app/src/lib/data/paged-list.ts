// The state of a list that loads a page at a time (leads). Pure, so the awkward cases are tested: a new filter
// while a page is still loading, a failed next page, pull to refresh, the same row arriving twice.
export type PagedState<Row, Extra> = {
  key: string;
  rows: Row[];
  page: number;
  total: number;
  extra: Extra | null;
  /** `loading` = nothing to show yet; `refreshing` = showing rows, replacing them. */
  status: 'loading' | 'ready' | 'error' | 'refreshing';
  more: 'idle' | 'loading' | 'error';
  error: unknown;
};

export type PagedEvent<Row, Extra> =
  | { type: 'reset'; key: string }
  | { type: 'refresh' }
  | { type: 'loaded'; key: string; page: number; rows: Row[]; total: number; extra: Extra }
  | { type: 'failed'; key: string; page: number; error: unknown }
  | { type: 'nextStarted' };

export function initialPaged<Row, Extra>(key: string): PagedState<Row, Extra> {
  return {
    key,
    rows: [],
    page: 0,
    total: 0,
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
      const fresh = e.rows.filter((r) => !seen.has(r.id));
      return {
        ...s,
        rows: e.page === 1 ? fresh : [...s.rows, ...fresh],
        page: e.page,
        total: e.total,
        extra: e.extra,
        status: 'ready',
        more: 'idle',
        error: null,
      };
    }
    case 'failed':
      if (e.key !== s.key) return s;
      // A failed first page leaves an error screen; a failed next page keeps the rows and offers Retry at the end.
      return e.page === 1 && s.rows.length === 0
        ? { ...s, status: 'error', more: 'idle', error: e.error }
        : { ...s, status: s.rows.length ? 'ready' : 'error', more: 'error', error: e.error };
    default:
      return s;
  }
}

export const hasMore = <R, E>(s: PagedState<R, E>) =>
  s.status !== 'loading' && s.rows.length < s.total;
