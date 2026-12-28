import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '../testing/hooks.ts';
import { usePoll } from './use-poll.ts';

const phone = vi.hoisted(() => ({
  currentState: 'active',
  listeners: new Set<(s: string) => void>(),
}));
vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
// A screen in front runs the effect; leaving it ends it.
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return { useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return phone.currentState;
    },
    addEventListener: (_: string, fn: (s: string) => void) => {
      phone.listeners.add(fn);
      return { remove: () => phone.listeners.delete(fn) };
    },
  },
}));

const goes = (state: string) => {
  phone.currentState = state;
  for (const l of phone.listeners) l(state);
};
const MS = 10_000;

describe('usePoll (M23-22)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    phone.currentState = 'active';
  });
  afterEach(() => {
    vi.useRealTimers();
    phone.listeners.clear();
  });

  it('asks every 10 seconds while the screen is in front, and stops when it is left', () => {
    const ask = vi.fn();
    const screen = mount(() => usePoll(ask, MS));
    vi.advanceTimersByTime(MS - 1);
    expect(ask).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * MS);
    expect(ask).toHaveBeenCalledTimes(3);
    screen.unmount();
    vi.advanceTimersByTime(5 * MS);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(phone.listeners.size).toBe(0);
  });

  it('stops in the background, asks once at coming back, and then goes on at the same pace', () => {
    const ask = vi.fn();
    mount(() => usePoll(ask, MS));
    goes('background');
    vi.advanceTimersByTime(10 * MS);
    expect(ask).not.toHaveBeenCalled();
    goes('active');
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MS);
    expect(ask).toHaveBeenCalledTimes(2); // one timer, not two
  });

  it('opened in the background, or switched off, it asks for nothing', () => {
    const ask = vi.fn();
    phone.currentState = 'background';
    mount(() => usePoll(ask, MS));
    phone.currentState = 'active';
    mount(() => usePoll(ask, MS, false));
    vi.advanceTimersByTime(3 * MS);
    expect(ask).not.toHaveBeenCalled();
  });

  it('calls the latest function, not the one of the first render', () => {
    const [first, second] = [vi.fn(), vi.fn()];
    let ask = first;
    const screen = mount(() => usePoll(ask, MS));
    ask = second;
    screen.render();
    vi.advanceTimersByTime(MS);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
