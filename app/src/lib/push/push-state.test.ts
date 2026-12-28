import { beforeEach, describe, expect, it } from 'vitest';
import { pushState } from './push-state.ts';

beforeEach(() => pushState.set(null));

describe('pushState', () => {
  it('keeps the token of a registration', () => {
    pushState.setSince(pushState.mark(), 'token');
    expect(pushState.get()).toBe('token');
  });

  it('does not keep a registration that finishes after the session ended (M23-09)', () => {
    const mark = pushState.mark();
    pushState.set(null); // the session ended meanwhile
    pushState.setSince(mark, 'token of the person before');
    expect(pushState.get()).toBeNull();
  });
});
