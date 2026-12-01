import { describe, expect, it } from 'vitest';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { groupByDay, isOutsideCurrentYear } from './thread-days.ts';

const msg = (id: string, ts: string): WaChatMessage => ({
  id,
  direction: 'in',
  origin: 'customer',
  type: 'text',
  text: 'hi',
  ts,
});

describe('groupByDay', () => {
  it('splits at Asia/Dubai midnight (UTC evening crosses the day)', () => {
    // 21:00 UTC on 14 Jun = 01:00 GST on 15 Jun.
    const groups = groupByDay(
      [
        msg('a', '2026-06-14T18:00:00.000Z'), // 22:00 GST 14 Jun
        msg('b', '2026-06-14T21:00:00.000Z'), // 01:00 GST 15 Jun
        msg('c', '2026-06-15T08:00:00.000Z'), // 12:00 GST 15 Jun
      ],
      'Asia/Dubai',
    );
    expect(groups.map((g) => g.dayKey)).toEqual(['2026-06-14', '2026-06-15']);
    expect(groups[0]?.messages.map((m) => m.id)).toEqual(['a']);
    expect(groups[1]?.messages.map((m) => m.id)).toEqual(['b', 'c']);
  });

  it('keeps an empty list empty', () => {
    expect(groupByDay([], 'Asia/Dubai')).toEqual([]);
  });
});

describe('isOutsideCurrentYear', () => {
  it('flags a prior-year message at the year boundary', () => {
    const now = new Date('2026-01-02T00:00:00.000Z');
    // 10:00 UTC on 31 Dec is still 2025 in Dubai (GST = UTC+4).
    expect(isOutsideCurrentYear('2025-12-31T10:00:00.000Z', 'Asia/Dubai', now)).toBe(true);
    expect(isOutsideCurrentYear('2026-01-01T00:00:00.000Z', 'Asia/Dubai', now)).toBe(false);
  });
});
