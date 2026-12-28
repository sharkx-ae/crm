import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../../components/ui/toast.tsx';
import { isSessionOver, isStale } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { type LoadStatus, onLoadFailure } from './refresh-failure.ts';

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

  const toast = useToast();
  const statusRef = useRef<LoadStatus>('loading');
  statusRef.current = state.status;

  // `refreshing`: a pull to refresh or the quiet refresh after a save. If that fails, what is shown stays (M23-21).
  const run = useCallback(
    async (refreshing = false) => {
      const k = keyRef.current;
      try {
        const data = await loadRef.current();
        if (k === keyRef.current) setState({ status: 'ready', data });
      } catch (error) {
        if (isStale(error) || k !== keyRef.current) return;
        if (onLoadFailure(statusRef.current, refreshing, error) === 'keep') {
          if (!isSessionOver(error)) toast(t('states.error.refreshFailed'), 'error');
        } else {
          setState({ status: 'error', error });
        }
      }
    },
    [toast],
  );
  const refresh = useCallback(() => run(true), [run]);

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
    refresh,
    setData: (data: T) => setState({ status: 'ready', data }),
  };
}
