import { useCallback, useEffect, useRef, useState } from 'react';
import { isStale } from '../api/error.ts';

type State<T> =
  | { status: 'loading'; data?: undefined; error?: undefined }
  | { status: 'ready'; data: T; error?: undefined }
  | { status: 'error'; data?: undefined; error: unknown };

// One thing loaded from the api: loading → ready or error, with reload. A slow answer for an old `key` is dropped.
export function useResource<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ status: 'loading' });
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);
  keyRef.current = key;

  const run = useCallback(async () => {
    const k = keyRef.current;
    try {
      const data = await loadRef.current();
      if (k === keyRef.current) setState({ status: 'ready', data });
    } catch (error) {
      if (isStale(error)) return;
      if (k === keyRef.current) setState({ status: 'error', error });
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the reload trigger on purpose
  useEffect(() => {
    setState({ status: 'loading' });
    void run();
  }, [key, run]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    void run();
  }, [run]);
  return {
    ...state,
    reload,
    refresh: run,
    setData: (data: T) => setState({ status: 'ready', data }),
  };
}
