export type InboxSignal = { conversationIds: readonly string[] | 'all'; summary: boolean };

export type SignalSource = (o: {
  projectId: string;
  onSignal: (signal: InboxSignal) => void;
  paused: () => boolean;
}) => () => void;

export const POLL_MS = 5_000;
export const TICK: InboxSignal = { conversationIds: 'all', summary: true };

/** ±10% so open tabs do not poll on the same instant. */
export function jitter(ms: number, random: () => number = Math.random): number {
  return Math.round(ms * (0.9 + random() * 0.2));
}

/** 5s, 10s, 20s, 40s, then 60s. */
export function backoffMs(failures: number): number {
  const step = Math.min(Math.max(failures, 1), 5);
  return Math.min(5_000 * 2 ** (step - 1), 60_000);
}

function isVisible(): boolean {
  return (globalThis.document?.visibilityState ?? 'visible') === 'visible';
}

// Every 5s while the tab is visible. Hidden tabs stay quiet. Showing the tab or focusing the window polls once.
export const pollingSource: SignalSource = ({ onSignal, paused }) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const arm = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      if (!stopped && isVisible() && !paused()) onSignal(TICK);
      arm();
    }, jitter(POLL_MS));
  };

  const onShow = () => {
    if (stopped || !isVisible() || paused()) return;
    onSignal(TICK);
  };

  globalThis.document?.addEventListener('visibilitychange', onShow);
  globalThis.window?.addEventListener('focus', onShow);
  arm();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    globalThis.document?.removeEventListener('visibilitychange', onShow);
    globalThis.window?.removeEventListener('focus', onShow);
  };
};
