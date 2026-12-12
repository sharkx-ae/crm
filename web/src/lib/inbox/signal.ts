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

class EventsHttpError extends Error {
  retryAfterMs?: number;
  constructor(retryAfterMs?: number) {
    super('events');
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Inbox signal from one events page. When `acceptKinds` is omitted, defaults to inbox kinds:
 * a message names its conversation; a lead or health change, or a pruned cursor, refreshes the whole list.
 */
export function signalFromEvents(
  body: EventsBody,
  acceptKinds?: readonly string[],
): InboxSignal | null {
  if (body.refresh) return TICK;
  const changes = body.changes ?? [];
  if (acceptKinds) {
    return changes.some((c) => acceptKinds.includes(c.kind)) ? TICK : null;
  }
  if (changes.some((c) => c.kind === 'lead' || c.kind === 'health')) return TICK;
  const ids = changes.filter((c) => c.kind === 'message').map((c) => c.id);
  if (ids.length === 0) return null;
  return { conversationIds: ids, summary: true };
}

type FetchEvents = (since: string | null, signal?: AbortSignal) => Promise<EventsBody>;

async function fetchEvents(since: string | null, signal?: AbortSignal): Promise<EventsBody> {
  const path = since ? `/api/events?since=${encodeURIComponent(since)}` : '/api/events';
  const res = await fetch(path, { cache: 'no-store', credentials: 'same-origin', signal });
  if (!res.ok) {
    const raw = res.headers.get('retry-after');
    const sec = raw ? Number(raw) : Number.NaN;
    throw new EventsHttpError(Number.isFinite(sec) && sec > 0 ? sec * 1000 : undefined);
  }
  return (await res.json()) as EventsBody;
}

/**
 * Polls `/api/events` and turns the page into an inbox signal. Errors back off (respecting Retry-After)
 * without triggering a redundant full refresh. Hidden tabs stay quiet.
 */
export function eventsSource(o?: {
  intervalMs?: number;
  fetchEvents?: FetchEvents;
  acceptKinds?: readonly string[];
}): SignalSource {
  const intervalMs = o?.intervalMs ?? POLL_MS;
  const load = o?.fetchEvents ?? fetchEvents;
  const acceptKinds = o?.acceptKinds;
  return ({ onSignal, paused }) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let inflight = false;
    let controller: AbortController | null = null;
    let cursor: string | null = null;
    let failures = 0;
    let lastShowAt = 0;

    const arm = (ms: number) => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void tick(), ms);
    };

    const tick = async () => {
      if (stopped || inflight) return;
      let retryAfterMs: number | undefined;
      if (isVisible() && !paused()) {
        inflight = true;
        controller = new AbortController();
        const current = controller;
        try {
          const body = await load(cursor, current.signal);
          if (stopped || current.signal.aborted) return;
          if (typeof body.cursor === 'string') cursor = body.cursor;
          failures = 0;
          const signal = signalFromEvents(body, acceptKinds);
          if (!stopped && signal) onSignal(signal);
        } catch (err) {
          if (stopped || current.signal.aborted) return;
          failures += 1;
          if (err instanceof EventsHttpError && err.retryAfterMs !== undefined) {
            retryAfterMs = err.retryAfterMs;
          }
        } finally {
          if (controller === current) {
            inflight = false;
            controller = null;
          }
        }
      }
      const wait = retryAfterMs ?? (failures > 0 ? backoffMs(failures) : intervalMs);
      arm(retryAfterMs !== undefined ? wait : jitter(wait));
    };

    const onShow = () => {
      if (stopped || !isVisible() || paused()) return;
      const now = Date.now();
      if (now - lastShowAt < 250) return;
      lastShowAt = now;
      if (timer) clearTimeout(timer);
      void tick();
    };

    globalThis.document?.addEventListener('visibilitychange', onShow);
    globalThis.window?.addEventListener('focus', onShow);
    // Prime the cursor immediately so the first ~30s of events are not swallowed by a cursorless jump to max.
    void tick();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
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
