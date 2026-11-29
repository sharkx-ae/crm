import { afterEach, describe, expect, it, vi } from 'vitest';
import { backoffMs, jitter, pollingSource, TICK } from './signal.ts';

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
