'use client';

import type { ReactNode } from 'react';
import { useTransition } from 'react';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { SLOW_POLL_MS } from '../../lib/inbox/signal.ts';
import { useEventsRefresh } from '../../lib/use-events-refresh.ts';
import { RefreshPauseProvider, useRefreshPaused } from '../leads/refresh-pause.tsx';

// The Overview has no filters, so the address holds no state. It reloads when /api/events reports a
// change, and never faster than every 30 s, and never while a mark is running in the waiting card.
export const OVERVIEW_REFRESH_MS = SLOW_POLL_MS;

export function OverviewRefresh({ children }: { children: ReactNode }) {
  return (
    <RefreshPauseProvider>
      <Refresher />
      {children}
    </RefreshPauseProvider>
  );
}

function Refresher() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const held = useRefreshPaused();
  useEventsRefresh({
    intervalMs: OVERVIEW_REFRESH_MS,
    paused: pending || held,
    acceptKinds: ['lead', 'health', 'task'],
    onRefresh: () => start(() => router.refresh()),
  });
  return null;
}
