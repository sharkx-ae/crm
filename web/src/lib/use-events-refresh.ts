'use client';

import { useEffect, useRef } from 'react';
import { eventsSource } from './inbox/signal.ts';

// F14a: refresh the server page when /api/events reports a change. Inbox and leads use 5s;
// everywhere else stays at 30s. The screen still uses a signal, not its own timer.
export function useEventsRefresh({
  intervalMs,
  paused,
  onRefresh,
  acceptKinds,
}: {
  intervalMs: number;
  paused: boolean;
  onRefresh: () => void;
  acceptKinds?: readonly string[];
}): void {
  const pausedRef = useRef(paused);
  const refreshRef = useRef(onRefresh);
  const kindsKey = acceptKinds ? acceptKinds.join(',') : '';
  pausedRef.current = paused;
  refreshRef.current = onRefresh;

  useEffect(() => {
    const kinds = kindsKey ? kindsKey.split(',') : undefined;
    return eventsSource({ intervalMs, acceptKinds: kinds })({
      projectId: 'page',
      paused: () => pausedRef.current,
      onSignal: () => {
        if (!pausedRef.current) refreshRef.current();
      },
    });
  }, [intervalMs, kindsKey]);
}
