import { describe, expect, it } from 'vitest';
import type { BusinessHoursDay } from '../../contracts/projects.ts';
import { localToUtc } from '../tasks/time.ts';
import { nextFireAt, nextOpening } from './hours.ts';

// Mon–Fri 09:00–18:00. Saturday and Sunday closed. Dubai unless a case names Casablanca.

const week = (): BusinessHoursDay[] =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    day,
    open: day < 6,
    from: '09:00',
    to: '18:00',
  }));

const at = (local: string, zone = 'Asia/Dubai') => localToUtc(local, zone);

const fires = (local: string, minutes: number, zone = 'Asia/Dubai', hours = week()) =>
  nextFireAt(at(local, zone), minutes, hours, zone).toISOString();

describe('nextFireAt', () => {
  it('Friday 17:50 with 15 minutes lands Monday 09:05', () => {
    expect(fires('2026-12-04T17:50', 15)).toBe(at('2026-12-07T09:05').toISOString());
  });

  it('Friday after close starts the whole window on Monday', () => {
    expect(fires('2026-12-04T19:00', 15)).toBe(at('2026-12-07T09:15').toISOString());
  });

  it('Saturday is closed, so a Saturday message waits until Monday', () => {
    expect(fires('2026-12-05T12:00', 15)).toBe(at('2026-12-07T09:15').toISOString());
  });

  it('a 02:00 message on an open day starts at that morning open', () => {
    expect(fires('2026-12-08T02:00', 15)).toBe(at('2026-12-08T09:15').toISOString());
  });

  it('uses the zone it is given, not a hardcoded Dubai offset', () => {
    const zone = 'Africa/Casablanca';
    expect(fires('2026-12-04T17:50', 15, zone)).toBe(at('2026-12-07T09:05', zone).toISOString());
    expect(fires('2026-12-04T17:50', 15, zone)).not.toBe(at('2026-12-07T09:05').toISOString());
  });

  it('a window that ends exactly on the close does not spill into the next day', () => {
    expect(fires('2026-12-04T17:45', 15)).toBe(at('2026-12-04T18:00').toISOString());
  });

  it('a short day pauses at close and resumes the next open morning', () => {
    const hours = week().map((d) => ({ ...d, to: '10:00' }));
    expect(fires('2026-12-07T09:50', 20, 'Asia/Dubai', hours)).toBe(
      at('2026-12-08T09:10').toISOString(),
    );
  });

  it('throws when no day is open', () => {
    const hours = week().map((d) => ({ ...d, open: false }));
    expect(() => nextFireAt(at('2026-12-04T12:00'), 15, hours, 'Asia/Dubai')).toThrow(
      /no open hours/,
    );
  });
});

describe('nextOpening', () => {
  it('stays put during open hours and waits out a closed night', () => {
    expect(nextOpening(at('2026-12-04T17:50'), week(), 'Asia/Dubai').toISOString()).toBe(
      at('2026-12-04T17:50').toISOString(),
    );
    expect(nextOpening(at('2026-12-04T19:00'), week(), 'Asia/Dubai').toISOString()).toBe(
      at('2026-12-07T09:00').toISOString(),
    );
  });
});
