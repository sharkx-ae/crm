import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/error.ts';
import { onLoadFailure } from './refresh-failure.ts';

describe('onLoadFailure (M23-21)', () => {
  it('keeps what is shown when a refresh fails', () => {
    expect(onLoadFailure('ready', true)).toBe('keep');
  });

  it('shows the error for a first load, a load for another key, or a refresh with nothing shown', () => {
    expect(onLoadFailure('loading', false)).toBe('show');
    expect(onLoadFailure('ready', false)).toBe('show'); // a new key's load: the old content is another list's
    expect(onLoadFailure('loading', true)).toBe('show');
    expect(onLoadFailure('error', true)).toBe('show');
  });

  it('does not keep what the api says is gone, or not for this person any more', () => {
    expect(onLoadFailure('ready', true, new ApiError('NOT_FOUND', 404))).toBe('show');
    expect(onLoadFailure('ready', true, new ApiError('FORBIDDEN', 403))).toBe('show');
    for (const e of [
      new ApiError('INTERNAL', 0, { kind: 'network' }),
      new ApiError('INTERNAL', 500),
      new ApiError('RATE_LIMITED', 429),
      new ApiError('INTERNAL', 404, { kind: 'contract' }), // not the api's own answer
    ])
      expect(onLoadFailure('ready', true, e)).toBe('keep');
  });
});

describe('the loading hooks', () => {
  for (const f of ['use-resource', 'use-kept-resource']) {
    it(`${f} keeps the content on a failed refresh and says so`, () => {
      const src = readFileSync(`src/lib/data/${f}.ts`, 'utf8');
      expect(src).toContain('onLoadFailure(');
      expect(src).toContain('states.error.refreshFailed');
      expect(src).not.toMatch(/refresh: run\b/); // a refresh is not the plain load
    });
  }
});
