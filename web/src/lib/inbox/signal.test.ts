import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  backoffMs,
  eventsSource,
  jitter,
  pollingSource,
  signalFromEvents,
  TICK,
} from './signal.ts';

type FakeDoc = {
  visibilityState: 'visible' | 'hidden';
  addEventListener: (name: string, fn: () => void) => void;
  removeEventListener: (name: string, fn: () => void) => void;
  emit: (name: string) => void;
};

function installDom(): FakeDoc {
  const listeners = new Map<string, Set<() => void>>();
  const doc: FakeDoc = {
    visibilityState: 'visible',
    addEventListener(name, fn) {
      const set = listeners.get(name) ?? new Set();
      set.add(fn);
      listeners.set(name, set);
    },
    removeEventListener(name, fn) {
      listeners.get(name)?.delete(fn);
    },
    emit(name) {
      for (const fn of listeners.get(name) ?? []) fn();
    },
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', {
    addEventListener: doc.addEventListener,
    removeEventListener: doc.removeEventListener,
  });
  return doc;
}

describe('inbox poll signal', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('waits 5s while visible, stays quiet while hidden, and fires when the tab returns', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.useFakeTimers();
    const doc = installDom();
    const seen: unknown[] = [];
    const stop = pollingSource({
      projectId: 'p',
      paused: () => false,
      onSignal: (signal) => seen.push(signal),
    });
    vi.advanceTimersByTime(4999);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([TICK]);
    doc.visibilityState = 'hidden';
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual([TICK]);
    doc.visibilityState = 'visible';
    doc.emit('visibilitychange');
    expect(seen).toEqual([TICK, TICK]);
    stop();
    vi.advanceTimersByTime(5000);
    expect(seen).toHaveLength(2);
  });

  it('does not tick while paused, and the backoff steps are capped', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(jitter(5000)).toBe(5000);
    expect(backoffMs(1)).toBe(5000);
    expect(backoffMs(2)).toBe(10_000);
    expect(backoffMs(3)).toBe(20_000);
    expect(backoffMs(4)).toBe(40_000);
    expect(backoffMs(8)).toBe(60_000);
    vi.useFakeTimers();
    installDom();
    const seen: number[] = [];
    pollingSource({
      projectId: 'p',
      paused: () => true,
      onSignal: () => seen.push(1),
    });
    vi.advanceTimersByTime(20_000);
    expect(seen).toEqual([]);
  });
});

describe('events source', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('maps a message to its conversation, and a lead or a stale cursor to everything', () => {
    expect(signalFromEvents({ changes: [{ kind: 'message', id: 'c1' }] })).toEqual({
      conversationIds: ['c1'],
      summary: true,
    });
    expect(signalFromEvents({ changes: [{ kind: 'lead', id: 'l1' }] })).toEqual(TICK);
    expect(signalFromEvents({ changes: [{ kind: 'health', id: 'h1' }] })).toEqual(TICK);
    expect(signalFromEvents({ refresh: true, changes: [] })).toEqual(TICK);
    expect(signalFromEvents({ changes: [{ kind: 'task', id: 't1' }] })).toBeNull();
    expect(signalFromEvents({ changes: [] })).toBeNull();
  });

  it('primes immediately then polls at 5s and signals the conversations that changed', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.useFakeTimers();
    installDom();
    const seen: unknown[] = [];
    const calls: (string | null)[] = [];
    const stop = eventsSource({
      fetchEvents: async (since) => {
        calls.push(since);
        if (since === null) return { cursor: '4', changes: [] };
        return { cursor: '5', changes: [{ kind: 'message', id: 'conv-1' }] };
      },
    })({ projectId: 'p', paused: () => false, onSignal: (s) => seen.push(s) });
    // Immediate cursor prime (avoids a 0–30s blind window) — no signal when changes are empty.
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([null]);
    expect(seen).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual([null, '4']);
    expect(seen).toEqual([{ conversationIds: ['conv-1'], summary: true }]);
    stop();
  });
});
