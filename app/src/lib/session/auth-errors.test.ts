import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/error.ts';
import { codeError, signInError } from './auth-errors.ts';

describe('signInError', () => {
  it('one message for a wrong password and an unknown email (the api sends one 401)', () => {
    expect(signInError(new ApiError('UNAUTHENTICATED', 401))).toContain(
      'email or password is not right',
    );
  });

  it('says how long to wait, rounded up to whole minutes', () => {
    expect(signInError(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 840 }))).toContain(
      '14 minutes',
    );
    expect(signInError(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 20 }))).toContain(
      '1 minutes',
    );
  });

  it('offline and timeouts read as such, never as a wrong password', () => {
    const msg = signInError(new ApiError('INTERNAL', 0, { kind: 'network' }));
    expect(msg).toContain('Check your connection');
    expect(msg).not.toContain('password');
  });
});

describe('codeError', () => {
  it('counts the tries left', () => {
    const e = new ApiError('VALIDATION', 422, { details: { attemptsLeft: 3 } });
    expect(codeError(e)).toEqual({
      message: expect.stringContaining('3 tries left'),
      needNewCode: false,
    });
  });

  it('asks for a new code when the api says so, or when the code expired', () => {
    expect(
      codeError(new ApiError('VALIDATION', 422, { details: { needNewCode: true } })).needNewCode,
    ).toBe(true);
    expect(
      codeError(new ApiError('VALIDATION', 422, { details: { expired: true } })).needNewCode,
    ).toBe(true);
  });

  it('with no detail it is a plain wrong code', () => {
    expect(codeError(new ApiError('VALIDATION', 422)).message).toContain('not right');
  });
});
