import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
