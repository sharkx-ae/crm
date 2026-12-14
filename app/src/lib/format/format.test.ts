import { describe, expect, it } from 'vitest';
import { dayIn, receivedRange } from './day-range.ts';
import { timeAgo } from './time-ago.ts';

const now = new Date('2026-12-14T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe('timeAgo', () => {
  it('is short and steps from minutes to hours to days', () => {
    expect(timeAgo(ago(20_000), now)).toBe('Just now');
    expect(timeAgo(ago(4 * 60_000), now)).toBe('4 min');
    expect(timeAgo(ago(2 * 3_600_000), now)).toBe('2 h');
    expect(timeAgo(ago(30 * 3_600_000), now)).toBe('Yesterday');
    expect(timeAgo(ago(3 * 86_400_000), now)).toBe('3 d');
  });

  it('falls back to a short date after two weeks, and never throws on a bad date', () => {
    expect(timeAgo(ago(20 * 86_400_000), now)).toBe('24 Nov');
    expect(timeAgo('not a date', now)).toBe('Just now');
  });

  it('a clock a little ahead of the server reads as just now, not negative', () => {
    expect(timeAgo(new Date(now.getTime() + 5_000).toISOString(), now)).toBe('Just now');
  });
});

describe('day ranges are in the client project time zone', () => {
  it('the same instant is a different calendar day in different zones', () => {
    const at = new Date('2026-12-14T21:30:00Z');
    expect(dayIn('UTC', at)).toBe('2026-12-14');
    expect(dayIn('Asia/Dubai', at)).toBe('2026-12-15'); // UTC+4
    expect(dayIn('America/Los_Angeles', at)).toBe('2026-12-14');
  });

  it('a zone the engine does not know falls back to the phone calendar instead of throwing', () => {
    const at = new Date('2026-12-14T12:00:00');
    expect(dayIn('Not/AZone', at)).toBe('2026-12-14');
  });

  it('presets give an inclusive from / to pair, and nothing for all time', () => {
    expect(receivedRange('all', 'UTC', now)).toEqual({});
    expect(receivedRange('last7', 'UTC', now)).toEqual({ from: '2026-12-08', to: '2026-12-14' });
    expect(receivedRange('last30', 'UTC', now)).toEqual({ from: '2026-11-15', to: '2026-12-14' });
  });
});
