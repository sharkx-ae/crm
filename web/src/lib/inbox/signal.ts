export type InboxSignal = { conversationIds: readonly string[] | 'all'; summary: boolean };

export type SignalSource = (o: {
  projectId: string;
  onSignal: (signal: InboxSignal) => void;
  paused: () => boolean;
}) => () => void;

export const POLL_MS = 5_000;
/** Overview, contacts and the bell stay at or under this (PRD: 30s outside inbox and leads). */
export const SLOW_POLL_MS = 30_000;
export const TICK: InboxSignal = { conversationIds: 'all', summary: true };

export type EventsBody = {
  refresh?: boolean;
  cursor?: string;
  changes?: { kind: string; id: string }[];
};

/**
 * Inbox signal from one events page. A message names its conversation. A lead or a health change,
 * or a pruned cursor, refreshes the whole list. Anything else (a task, a bell row) is not an inbox change.
 */
export function signalFromEvents(body: EventsBody): InboxSignal | null {
  if (body.refresh) return TICK;
  const changes = body.changes ?? [];
  if (changes.some((c) => c.kind === 'lead' || c.kind === 'health')) return TICK;
  const ids = changes.filter((c) => c.kind === 'message').map((c) => c.id);
  if (ids.length === 0) return null;
  return { conversationIds: ids, summary: true };
}

type FetchEvents = (since: string | null) => Promise<EventsBody>;

async function fetchEvents(since: string | null): Promise<EventsBody> {
  const path = since ? `/api/events?since=${encodeURIComponent(since)}` : '/api/events';
  const res = await fetch(path, { cache: 'no-store', credentials: 'same-origin' });
  if (!res.ok) throw new Error('events');
  return (await res.json()) as EventsBody;
}

/**
 * Polls `/api/events` and turns the page into an inbox signal. A failed request still signals a full
 * refresh, so a down endpoint does not freeze the screen. Hidden tabs stay quiet.
 */
export function eventsSource(o?: { intervalMs?: number; fetchEvents?: FetchEvents }): SignalSource {
  const intervalMs = o?.intervalMs ?? POLL_MS;
  const load = o?.fetchEvents ?? fetchEvents;
  return ({ onSignal, paused }) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let cursor: string | null = null;
    let failures = 0;

    const arm = (ms: number) => {
      if (stopped) return;
      timer = setTimeout(() => void tick(), ms);
    };

    const tick = async () => {
      if (stopped) return;
      if (isVisible() && !paused()) {
        try {
          const body = await load(cursor);
          if (typeof body.cursor === 'string') cursor = body.cursor;
          failures = 0;
          const signal = signalFromEvents(body);
          if (!stopped && signal) onSignal(signal);
        } catch {
          failures += 1;
          if (!stopped) onSignal(TICK);
        }
      }
      const wait = failures > 0 ? backoffMs(failures) : intervalMs;
      arm(jitter(wait));
    };

    const onShow = () => {
      if (stopped || !isVisible() || paused()) return;
      if (timer) clearTimeout(timer);
      void tick();
    };

    globalThis.document?.addEventListener('visibilitychange', onShow);
    globalThis.window?.addEventListener('focus', onShow);
    arm(jitter(intervalMs));

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      globalThis.document?.removeEventListener('visibilitychange', onShow);
      globalThis.window?.removeEventListener('focus', onShow);
    };
  };
}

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
