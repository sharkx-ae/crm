import { describe, expect, it } from 'vitest';
import { ApiError, isStale } from './error.ts';
import { errorMessage } from './error-message.ts';

describe('a stale answer (the session changed while it was on its way)', () => {
  it('has no message for the person, and is told apart from a failed call', () => {
    const stale = new ApiError('INTERNAL', 0, { kind: 'stale' });
    expect(isStale(stale)).toBe(true);
    expect(errorMessage(stale)).toBe('');
    expect(isStale(new ApiError('INTERNAL', 0, { kind: 'network' }))).toBe(false);
    expect(errorMessage(new ApiError('INTERNAL', 0, { kind: 'network' }))).not.toBe('');
  });
});
