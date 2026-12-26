import { describe, expect, it } from 'vitest';
import { dayStats, plainDay } from './overview-days.ts';

const days = (counts: number[]) =>
  counts.map((count, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, count }));

describe('dayStats', () => {
  it('totals the days, averages them to whole leads, and names the best day', () => {
    const s = dayStats(days([0, 4, 1, 0, 4]));
    expect(s.total).toBe(9);
    expect(s.perDay).toBe(2); // 1.8 rounds to 2
    expect(s.best).toEqual({ date: '2026-11-02', count: 4 }); // the earliest of the two best days
  });

  it('has no best day when every day is 0', () => {
    expect(dayStats(days([0, 0, 0])).best).toBeNull();
    expect(dayStats([])).toEqual({ total: 0, perDay: 0, best: null });
  });
});

describe('plainDay', () => {
  it('writes a calendar day as "25 Nov", and nothing for a bad one', () => {
    expect(plainDay('2026-11-25')).toBe('25 Nov');
    expect(plainDay('nope')).toBe('');
  });
});
