import { describe, expect, it } from 'vitest';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { clockIn, dayKeyIn, dayLabel, withDaySeparators } from './thread-days.ts';

const words = { today: 'Today', yesterday: 'Yesterday' };
const msg = (id: string, ts: string) => ({ id, ts }) as unknown as WaChatMessage;

describe('times and days follow the client project zone, not the phone', () => {
  it('the same instant is two different days in Dubai and in Los Angeles', () => {
    const ts = '2026-06-15T22:30:00.000Z';
    expect(dayKeyIn(ts, 'Asia/Dubai')).toBe('2026-06-16'); // 02:30 on the 16th
    expect(dayKeyIn(ts, 'America/Los_Angeles')).toBe('2026-06-15'); // 15:30 on the 15th
    expect(clockIn(ts, 'Asia/Dubai')).toBe('02:30');
    expect(clockIn(ts, 'America/Los_Angeles')).toBe('15:30');
  });

  it('says nothing for a date that is not one', () => {
    expect(dayKeyIn('nope', 'Asia/Dubai')).toBe('');
    expect(clockIn('nope', 'Asia/Dubai')).toBe('');
  });
});

describe('dayLabel', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');
  it('is Today, Yesterday, then a short date, with the year only in another year', () => {
    expect(dayLabel('2026-12-26T08:00:00.000Z', 'Asia/Dubai', words, now)).toBe('Today');
    expect(dayLabel('2026-12-25T08:00:00.000Z', 'Asia/Dubai', words, now)).toBe('Yesterday');
    expect(dayLabel('2026-06-15T08:00:00.000Z', 'Asia/Dubai', words, now)).toBe('15 Jun');
    expect(dayLabel('2025-06-15T08:00:00.000Z', 'Asia/Dubai', words, now)).toBe('15 Jun 2025');
  });

  it('counts the day in the project zone (late evening UTC is already tomorrow in Dubai)', () => {
    // 21:30 UTC on the 25th is 01:30 on the 26th in Dubai: Today, not Yesterday
    expect(dayLabel('2026-12-25T21:30:00.000Z', 'Asia/Dubai', words, now)).toBe('Today');
  });
});

describe('withDaySeparators (newest first, for an inverted list)', () => {
  const label = (iso: string) =>
    dayLabel(iso, 'Asia/Dubai', words, new Date('2026-12-26T10:00:00.000Z'));

  it('puts one separator after the oldest message of each day, and one for the last day', () => {
    const rows = [
      msg('c', '2026-12-26T09:00:00.000Z'),
      msg('b', '2026-12-26T05:00:00.000Z'),
      msg('a', '2026-12-25T09:00:00.000Z'),
    ];
    expect(withDaySeparators(rows, 'Asia/Dubai', label).map((i) => `${i.kind}:${i.id}`)).toEqual([
      'message:c',
      'message:b',
      'day:day-2026-12-26',
      'message:a',
      'day:day-2026-12-25',
    ]);
  });

  it('splits at midnight in the project zone, not at midnight UTC', () => {
    const rows = [
      msg('b', '2026-12-25T20:30:00.000Z'), // 00:30 on the 26th in Dubai
      msg('a', '2026-12-25T19:30:00.000Z'), // 23:30 on the 25th in Dubai
    ];
    const kinds = withDaySeparators(rows, 'Asia/Dubai', label).map((i) => i.kind);
    expect(kinds).toEqual(['message', 'day', 'message', 'day']);
  });

  it('is empty for no messages', () => {
    expect(withDaySeparators([], 'Asia/Dubai', label)).toEqual([]);
  });
});
