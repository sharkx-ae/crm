import { describe, expect, it } from 'vitest';
import { AppError } from '../../../lib/errors/index.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const T = '2026-06-01T12:00:00.123456Z';

describe('inbox cursor', () => {
  it('round-trips microsecond text', () => {
    const raw = encodeCursor({ t: T, id: ID });
    expect(decodeCursor(raw)).toEqual({ t: T, id: ID });
  });

  it('rejects a millisecond timestamp and a bad id', () => {
    const ms = encodeCursor({ t: '2026-06-01T12:00:00.123Z', id: ID });
    const badId = encodeCursor({ t: T, id: 'not-a-uuid' });
    for (const raw of [ms, badId, '%%%', '']) {
      expect(() => decodeCursor(raw)).toThrow(AppError);
    }
  });
});
