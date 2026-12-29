import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useToast } from '../../components/ui/toast.tsx';
import { isSessionOver, isStale } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { useStillOpen } from '../nav/use-still-open.ts';
import {
  hasMore,
  initialPaged,
  isFailedRefresh,
  type PagedState,
  pagedReducer,
} from './paged-list.ts';
import { isTakenAway } from './refresh-failure.ts';

type Page<Row, Extra> = { rows: Row[]; total: number; more?: boolean; extra: Extra };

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

  const stateRef = useRef(state);
  stateRef.current = state;
  const toast = useToast();
  const stillOpen = useStillOpen();

  // Moves with every load of page 1. An answer asked for before that is dropped: an older page 1 would bring back what was
  // deleted meanwhile, and an older page 3 after a new page 1 would leave the people of page 2 out.
  const turn = useRef(0);
  const load = useCallback(
    async (page: number) => {
      const k = keyRef.current;
      if (page === 1) turn.current += 1;
      const mine = turn.current;
      const late = () => mine !== turn.current || k !== keyRef.current;
      try {
        let res = await fetchRef.current(page);
        if (res.more === undefined && late()) return; // a list with cursors keeps its own order (cursor-pager.ts)
        // Pages go by number, so when rows were deleted the next ones moved up, onto a page already loaded: ask for that
        // page once more. The rows already shown are dropped as always.
        if (page > 1 && res.more === undefined && res.total < stateRef.current.total) {
          const before = await fetchRef.current(page - 1);
          if (late()) return;
          res = { ...res, rows: [...before.rows, ...res.rows] };
        }
        dispatch({ type: 'loaded', key: k, page, ...res });
      } catch (error) {
        if (isStale(error) || late()) return;
        const told = isTakenAway(error) || isSessionOver(error); // by the error page, or by the sign-in page
        if (!told && stillOpen() && isFailedRefresh(stateRef.current, { key: k, page })) {
          toast(t('states.error.refreshFailed'), 'error');
        }
        dispatch({ type: 'failed', key: k, page, error });
      }
    },
    [toast, stillOpen],
  );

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
