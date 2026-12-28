import { useCallback, useEffect, useRef, useState } from 'react';
import { isStale } from '../api/error.ts';
import { latestGate } from './latest-gate.ts';

type State<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T; pending: boolean }
  | { status: 'error'; error: unknown };

/**
 * One thing loaded from the api, for a screen whose inputs change while the person looks at it (Reports). Unlike
 * `useResource`, a change of `key` keeps the old answer on screen and marks it `pending` (the screen dims it) until the
 * new answer arrives. A late answer for an older key never replaces a newer one: only the latest request may land.
 * `refresh` asks again without touching what is shown.
 */
export function useKeptResource<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ status: 'loading' });
  const loadRef = useRef(load);
  loadRef.current = load;
  const gate = useRef(latestGate()).current;

  const run = useCallback(async () => {
    const mine = gate.next();
    try {
      const data = await loadRef.current();
      if (gate.isLatest(mine)) setState({ status: 'ready', data, pending: false });
    } catch (error) {
      if (isStale(error)) return;
      if (gate.isLatest(mine)) setState({ status: 'error', error });
    }
  }, [gate]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the reload trigger on purpose
  useEffect(() => {
    setState((cur) =>
      cur.status === 'ready'
        ? { status: 'ready', data: cur.data, pending: true }
        : { status: 'loading' },
    );
    void run();
  }, [key, run]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    void run();
  }, [run]);
  return { state, reload, refresh: run };
}
