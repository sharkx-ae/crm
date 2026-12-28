import { useCallback, useEffect, useReducer, useRef } from 'react';
import { isStale } from '../api/error.ts';
import { hasMore, initialPaged, type PagedState, pagedReducer } from './paged-list.ts';

type Page<Row, Extra> = { rows: Row[]; total: number; extra: Extra };

// A list that loads page 1 when `key` changes, appends the next page on demand, and refreshes on request.
// `fetchPage` is read through a ref, so passing a new closure each render does not reload anything.
export function usePagedList<Row extends { id: string }, Extra>(
  key: string,
  fetchPage: (page: number) => Promise<Page<Row, Extra>>,
) {
  const [state, dispatch] = useReducer(pagedReducer<Row, Extra>, key, (k) =>
    initialPaged<Row, Extra>(k),
  );
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const keyRef = useRef(key);
  keyRef.current = key;

  const load = useCallback(async (page: number) => {
    const k = keyRef.current;
    try {
      const res = await fetchRef.current(page);
      dispatch({ type: 'loaded', key: k, page, ...res });
    } catch (error) {
      if (isStale(error)) return;
      dispatch({ type: 'failed', key: k, page, error });
    }
  }, []);

  const first = useRef(true);
  useEffect(() => {
    if (!first.current) dispatch({ type: 'reset', key });
    first.current = false;
    void load(1);
  }, [key, load]);

  const refresh = useCallback(async () => {
    dispatch({ type: 'refresh' });
    await load(1);
  }, [load]);

  /** Fold fresh newest rows into the list without dropping the older pages that were loaded. */
  const merge = useCallback((rows: Row[], extra: Extra) => {
    dispatch({ type: 'merged', key: keyRef.current, rows, extra });
  }, []);

  const loadMore = useCallback(() => {
    if (state.more === 'loading' || state.status !== 'ready' || !hasMore(state)) return;
    dispatch({ type: 'nextStarted' });
    void load(state.page + 1);
  }, [state, load]);

  const retry = useCallback(() => {
    if (state.status === 'error') {
      dispatch({ type: 'reset', key });
      void load(1);
    } else {
      dispatch({ type: 'nextStarted' });
      void load(state.page + 1);
    }
  }, [state.status, state.page, key, load]);

  return { state: state as PagedState<Row, Extra>, refresh, merge, loadMore, retry };
}
