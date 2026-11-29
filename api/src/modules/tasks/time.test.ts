import { describe, expect, it } from 'vitest';
import { localToUtc, utcToLocal } from './time.ts';

describe('client wall-clock time', () => {
  it('turns a Dubai wall time into the UTC instant (no DST, +04:00)', () => {
    expect(localToUtc('2026-12-01T00:30', 'Asia/Dubai').toISOString()).toBe(
      '2026-11-30T20:30:00.000Z',
    );
  });

  it('follows daylight saving: New York is -05:00 in winter and -04:00 in summer', () => {
    expect(localToUtc('2026-12-01T09:00', 'America/New_York').toISOString()).toBe(
      '2026-12-01T14:00:00.000Z',
    );
    expect(localToUtc('2026-07-01T09:00', 'America/New_York').toISOString()).toBe(
      '2026-07-01T13:00:00.000Z',
    );
  });

  it('round-trips, including across the date line from UTC', () => {
    for (const [local, zone] of [
      ['2026-12-31T23:45', 'Asia/Dubai'],
      ['2026-01-01T00:00', 'Pacific/Auckland'],
      ['2026-11-01T01:30', 'America/Los_Angeles'],
    ] as const) {
      expect(utcToLocal(localToUtc(local, zone), zone)).toBe(local);
    }
  });
});
