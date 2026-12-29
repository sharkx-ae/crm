import { describe, expect, it } from 'vitest';
import type { OverviewResponse } from '../../contracts/reports.ts';
import {
  attention,
  foldSourceRows,
  sourceRows,
  stageRows,
  TAB_OF_STATUS,
} from './overview-panels.ts';

describe('stageRows', () => {
  it('counts each stage with its share of the total', () => {
    const { total, rows } = stageRows({ new: 5, mql: 3, sql: 1, notQualified: 1 });
    expect(total).toBe(10);
    expect(rows.map((r) => [r.status, r.count, r.share])).toEqual([
      ['new', 5, 50],
      ['mql', 3, 30],
      ['sql', 1, 10],
      ['not_qualified', 1, 10],
    ]);
  });

  it('gives a share of 0, not NaN, when there are no leads', () => {
    const { total, rows } = stageRows({ new: 0, mql: 0, sql: 0, notQualified: 0 });
    expect(total).toBe(0);
    expect(rows.every((r) => r.share === 0)).toBe(true);
  });

  it('maps every status to a Leads tab', () => {
    expect(TAB_OF_STATUS.new).toBe('unreviewed');
    expect(TAB_OF_STATUS.not_qualified).toBe('not_qualified');
  });
});

describe('sourceRows', () => {
  it('ranks by leads, drops empty sources and rounds the SQL rate', () => {
    const rows = sourceRows([
      { source: 'meta', leads: 3, mql: 2, sql: 1 },
      { source: 'google', leads: 8, mql: 4, sql: 2 },
      { source: 'tiktok', leads: 0, mql: 0, sql: 0 },
    ]);
    expect(rows.map((r) => [r.source, r.leads, r.sqlRate])).toEqual([
      ['google', 8, 25],
      ['meta', 3, 33],
    ]);
  });
});

describe('foldSourceRows (M10 S5)', () => {
  const row = (source: string, leads: number) => ({ source, leads, mql: 1, sql: 1, sqlRate: 0 });

  it('keeps up to five rows as they are', () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((s) => row(s, 5));
    expect(foldSourceRows(rows)).toHaveLength(5);
    expect(foldSourceRows(rows).every((r) => r.kind === 'source')).toBe(true);
  });

  it('folds more than five into the top four and "Other (n sources)", and the leads still add up', () => {
    const rows = [10, 8, 6, 4, 3, 2].map((n, i) => row(`s${i}`, n));
    const folded = foldSourceRows(rows);
    expect(folded).toHaveLength(5);
    const other = folded[4];
    expect(other).toMatchObject({ kind: 'other', sources: 2, leads: 5, mql: 2, sql: 2 });
    expect(folded.reduce((n, r) => n + r.leads, 0)).toBe(33);
  });
});

describe('attention', () => {
  const base = { kpis: {}, perDay: [], bySource: [] };
  it('is for staff only', () => {
    const staff = {
      ...base,
      view: 'staff',
      attention: { slowReplies: 2, overdueTasks: 1 },
    } as unknown as OverviewResponse;
    const client = { ...base, view: 'client', waiting: [] } as unknown as OverviewResponse;
    expect(attention(staff)).toEqual({ slowReplies: 2, overdueTasks: 1 });
    expect(attention(client)).toBeNull();
  });
});
