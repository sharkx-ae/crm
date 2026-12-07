'use client';

import { useEffect, useRef } from 'react';
import { eventsSource } from './inbox/signal.ts';

// F14a: refresh the server page when /api/events reports a change. Inbox and leads use 5s;
// everywhere else stays at 30s. The screen still uses a signal, not its own timer.
export function useEventsRefresh({
  intervalMs,
  paused,
  onRefresh,
}: {
  intervalMs: number;
  paused: boolean;
  onRefresh: () => void;
}): void {
  const pausedRef = useRef(paused);
  const refreshRef = useRef(onRefresh);
  pausedRef.current = paused;
  refreshRef.current = onRefresh;

  useEffect(() => {
    return eventsSource({ intervalMs })({
      projectId: 'page',
      paused: () => pausedRef.current,
      onSignal: () => {
        if (!pausedRef.current) refreshRef.current();
      },
    });
  }, [intervalMs]);
}
