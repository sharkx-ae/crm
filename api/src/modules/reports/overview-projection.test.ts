import { describe, expect, it } from 'vitest';
import { overviewResponse } from '../../contracts/reports.ts';
import { type OverviewData, projectOverview } from './projection.ts';

// R13: the new Overview fields. A client gets counts and the recent list without owner, notes or attention counters.
const base: OverviewData = {
  kpis: { leads30: 3, newToday: 1, medianFirstReplyMin: 4, mqlRate: 0.5, sqlRate: 0.25 },
  perDay: Array.from({ length: 30 }, (_, i) => ({
    date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
    count: 0,
  })),
  bySource: [{ source: 'meta', count: 3 }],
  byStatus: { new: 1, mql: 1, sql: 1, notQualified: 0 },
  sourceQuality: [{ source: 'meta', leads: 3, mql: 1, sql: 1 }],
  recent: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Aisha',
      source: 'meta',
      campaign: 'Summer',
      status: 'new',
      createdAt: new Date('2026-12-21T09:00:00Z'),
      // @ts-expect-error a column the query might select by mistake must never reach a response
      ownerName: 'Secret manager',
    },
  ],
  attention: { slowReplies: 2, overdueTasks: 1 },
  waitingCount: 0,
  waiting: [],
};

describe('projectOverview (R13 fields)', () => {
  it('staff get attention counts, status counts and the recent list', () => {
    const o = projectOverview({ role: 'manager' }, base);
    expect(o.view).toBe('staff');
    expect(o.view === 'staff' && o.attention).toEqual({ slowReplies: 2, overdueTasks: 1 });
    expect(o.byStatus).toEqual({ new: 1, mql: 1, sql: 1, notQualified: 0 });
    expect(overviewResponse.safeParse(o).success).toBe(true);
  });

  it('a client never gets attention counters, owner names or notes', () => {
    const o = projectOverview({ role: 'client' }, base);
    expect(o.view).toBe('client');
    expect('attention' in o).toBe(false);
    expect(JSON.stringify(o)).not.toContain('Secret manager');
    expect(Object.keys(o.recent[0] ?? {}).sort()).toEqual(
      ['campaign', 'createdAt', 'id', 'name', 'source', 'status'].sort(),
    );
    expect(overviewResponse.safeParse(o).success).toBe(true);
  });
});
