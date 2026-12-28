import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n/index.ts';
import { ApiError, isStale } from './error.ts';
import { errorMessage, saveErrorMessage } from './error-message.ts';

describe('a stale answer (the session changed while it was on its way)', () => {
  it('has no message for the person, and is told apart from a failed call', () => {
    const stale = new ApiError('INTERNAL', 0, { kind: 'stale' });
    expect(isStale(stale)).toBe(true);
    expect(errorMessage(stale)).toBe('');
    expect(isStale(new ApiError('INTERNAL', 0, { kind: 'network' }))).toBe(false);
    expect(errorMessage(new ApiError('INTERNAL', 0, { kind: 'network' }))).not.toBe('');
  });
});

describe('a change that could not be saved (M23-06)', () => {
  const failed = 'We could not save this note.';

  it('says what did not work for a server error, never "we could not load this"', () => {
    for (const e of [
      new ApiError('INTERNAL', 500),
      new ApiError('VALIDATION', 422),
      new ApiError('RATE_LIMITED', 429),
      new ApiError('INTERNAL', 200, { kind: 'contract' }),
      new Error('x'),
    ]) {
      expect(saveErrorMessage(e, failed)).toBe(failed);
      expect(errorMessage(e)).toBe(t('states.error.generic'));
    }
  });

  it('keeps a known reason: offline, too slow, no permission, gone, a limit', () => {
    for (const [e, text] of [
      [new ApiError('INTERNAL', 0, { kind: 'network' }), t('states.error.network')],
      [new ApiError('INTERNAL', 0, { kind: 'timeout' }), t('states.error.timeout')],
      [new ApiError('FORBIDDEN', 403), t('states.error.forbidden')],
      [new ApiError('NOT_FOUND', 404), t('states.error.notFound')],
      [
        new ApiError('RATE_LIMITED', 429, { retryAfterSec: 9 }),
        t('states.error.rateLimited', { seconds: 9 }),
      ],
    ] as const) {
      expect(saveErrorMessage(e, failed)).toBe(text);
    }
    expect(saveErrorMessage(new ApiError('INTERNAL', 0, { kind: 'stale' }), failed)).toBe('');
  });

  it('only what loads something uses the words for loading', () => {
    const users = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
      .filter((f) => {
        const src = readFileSync(`src/${f}`, 'utf8');
        return /\berrorMessage\(/.test(src) || src.includes("'states.error.generic'");
      });
    expect(users.sort()).toEqual([
      'components/conversion/event-log.tsx',
      'components/states/error-state.tsx',
      'lib/api/error-message.ts',
      'lib/data/use-board.ts',
    ]);
  });
});
