import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isStale } from '../api/error.ts';
import { errorMessage } from '../api/error-message.ts';
import { useSession } from '../session/session-context.tsx';
import { boardOf, pipelineStore, usePipeline } from './pipeline-store.ts';

/** Loads the board of a client project for the chosen filters, and again each time the screen comes back into view. */
export function useBoard(projectId: string) {
  const { api } = useSession();
  const state = boardOf(usePipeline(), projectId);
  const { from, to, source, status } = state.filters;
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    pipelineStore.open([projectId, from, to, source, status].join('|'));
    const mine = pipelineStore.begin();
    try {
      const board = await api.pipeline(projectId, {
        from: from ?? undefined,
        to: to ?? undefined,
        source: source ?? undefined,
        status: status ?? undefined,
      });
      pipelineStore.loaded(mine, board);
    } catch (error) {
      if (isStale(error)) return; // the session changed while this was on its way: nothing to say
      pipelineStore.failed(mine, error, errorMessage(error));
    }
  }, [api, projectId, from, to, source, status]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `reloads` asks for the board again on purpose
  useEffect(() => {
    void load();
  }, [load, state.reloads]);

  // Coming back: the first time is the load above. While a move has no answer yet, the board is asked for after it.
  const latest = useRef(load);
  latest.current = load;
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current && !pipelineStore.reloadAfterMoves()) void latest.current();
      seen.current = true;
    }, []),
  );

  // Read here, so it is not on screen at the next visit.
  useEffect(() => pipelineStore.clearNotice, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    pipelineStore.clearNotice();
    await latest.current();
    setRefreshing(false);
  }, []);
  return { state, refresh, refreshing };
}
