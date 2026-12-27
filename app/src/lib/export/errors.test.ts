import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/error.ts';
import { exportErrorText } from './errors.ts';

describe('what a failed export says', () => {
  it('asks for a smaller filter when there are too many leads', () => {
    const e = new ApiError('VALIDATION', 422, { details: { reason: 'too_many', max: 10000 } });
    expect(exportErrorText(e)).toBe('Too many leads to export. Narrow the filter.');
  });

  it('says when to try again after 20 exports in 15 minutes, in whole minutes', () => {
    expect(exportErrorText(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 600 }))).toBe(
      'You have made many exports. Try again in 10 minutes.',
    );
    expect(exportErrorText(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 20 }))).toBe(
      'You have made many exports. Try again in 1 minute.',
    );
  });

  it('says it did not work for anything else, never a code or a body', () => {
    expect(exportErrorText(new ApiError('INTERNAL', 500))).toBe(
      'The export did not work. Try again.',
    );
    expect(exportErrorText(new Error('boom: secret'))).toBe('The export did not work. Try again.');
    expect(exportErrorText(new ApiError('INTERNAL', 0, { kind: 'network' }))).toBe(
      'The export did not work. Try again.',
    );
  });
});
