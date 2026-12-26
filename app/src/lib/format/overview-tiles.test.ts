import { describe, expect, it } from 'vitest';
import type { OverviewResponse } from '../../contracts/reports.ts';
import { minutesLabel, overviewTiles } from './overview-tiles.ts';

const series = {
  perDay: Array.from({ length: 30 }, (_, i) => ({
    date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
    count: i,
  })),
  bySource: [],
  // R13 fields (defaults of the contract): the phone does not show them
  byStatus: { new: 0, mql: 0, sql: 0, notQualified: 0 },
  sourceQuality: [],
  recent: [],
};
const attention = { slowReplies: 0, overdueTasks: 0 };
const base = { leads30: 184, newToday: 6, medianFirstReplyMin: 95, mqlRate: 0.253, sqlRate: 0.1 };

describe('overviewTiles', () => {
  it('a client user gets six tiles including Waiting for review, last, never more', () => {
    const client: OverviewResponse = {
      view: 'client',
      kpis: { ...base, waiting: 12 },
      ...series,
      waiting: [],
    };
    const tiles = overviewTiles(client);
    expect(tiles.map((t) => t.key)).toEqual([
      'leads30',
      'newToday',
      'firstReply',
      'mqlRate',
      'sqlRate',
      'waiting',
    ]);
    expect(tiles).toHaveLength(6);
    expect(tiles.find((t) => t.key === 'waiting')?.value).toBe('12');
  });

  it('staff get five: the same without Waiting for review', () => {
    const staff: OverviewResponse = { view: 'staff', kpis: base, ...series, attention };
    expect(overviewTiles(staff).map((t) => t.key)).toEqual([
      'leads30',
      'newToday',
      'firstReply',
      'mqlRate',
      'sqlRate',
    ]);
  });

  it('rates are whole percents and a missing number says so instead of showing 0', () => {
    const staff: OverviewResponse = {
      view: 'staff',
      kpis: { ...base, mqlRate: null, sqlRate: 0.1, medianFirstReplyMin: null },
      ...series,
      attention,
    };
    const byKey = Object.fromEntries(overviewTiles(staff).map((t) => [t.key, t.value]));
    expect(byKey.mqlRate).toBe('None yet');
    expect(byKey.sqlRate).toBe('10%');
    expect(byKey.firstReply).toBe('None yet');
  });
});

describe('tile look (M10 S5)', () => {
  const client = (waiting: number): OverviewResponse => ({
    view: 'client',
    kpis: { ...base, waiting },
    ...series,
    waiting: [],
  });

  it('the top lines take turns: blue, violet, rose', () => {
    expect(overviewTiles(client(0)).map((t) => t.line)).toEqual([
      'blue',
      'violet',
      'rose',
      'blue',
      'violet',
      'rose',
    ]);
  });

  it('the Waiting number is in the accent colour only above 0', () => {
    expect(overviewTiles(client(3)).find((t) => t.key === 'waiting')?.accent).toBe(true);
    expect(overviewTiles(client(0)).find((t) => t.key === 'waiting')?.accent).toBe(false);
  });
});

describe('minutesLabel', () => {
  it('says "<1 min" for a first reply of 0 minutes, not "0 min"', () => {
    expect(minutesLabel(0)).toBe('<1 min');
    expect(minutesLabel(0.4)).toBe('<1 min');
    expect(minutesLabel(1)).toBe('1 min');
  });

  it('stays in minutes under an hour, then hours and minutes', () => {
    expect(minutesLabel(42)).toBe('42 min');
    expect(minutesLabel(95)).toBe('1 h 35 min');
    expect(minutesLabel(null)).toBe('None yet');
  });
});
