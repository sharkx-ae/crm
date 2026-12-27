import { beforeEach, describe, expect, it } from 'vitest';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { reportKey, reportsStore } from './reports-store.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

// Only what the store reads from an answer.
const answerOf = (campaigns: string[], from = '2026-10-01', to = '2026-12-26') =>
  ({ campaigns, from, to }) as unknown as ReportsBreakdown;

describe('the Reports choices', () => {
  beforeEach(() => reportsStore.clear());

  it('start from the defaults: 30 days, no filter', () => {
    reportsStore.enter(A);
    expect(reportsStore.get().choice).toEqual({
      range: { kind: 'preset', days: 30 },
      source: null,
      status: null,
      campaign: null,
    });
  });

  it('keep what the person chose while the same client project is open', () => {
    reportsStore.enter(A);
    reportsStore.setRange({ kind: 'preset', days: 7 });
    reportsStore.setFilters({ source: 'meta', status: null, campaign: null });
    reportsStore.enter(A);
    expect(reportsStore.get().choice.range).toEqual({ kind: 'preset', days: 7 });
    expect(reportsStore.get().choice.source).toBe('meta');
  });

  it('are dropped, with the campaign names, when the client project changes', () => {
    reportsStore.enter(A);
    reportsStore.setRange({ kind: 'preset', days: 90 });
    reportsStore.learn(
      reportKey(A, reportsStore.get().choice),
      answerOf(['Two-bedroom launch']),
      reportsStore.generation(),
    );
    reportsStore.enter(B);
    expect(reportsStore.get().choice.range).toEqual({ kind: 'preset', days: 30 });
    expect(reportsStore.get().campaigns).toEqual([]);
    expect(reportsStore.get().projectId).toBe(B);
  });

  it('are emptied at sign-out', () => {
    reportsStore.enter(A);
    reportsStore.learn(
      reportKey(A, reportsStore.get().choice),
      answerOf(['x']),
      reportsStore.generation(),
    );
    reportsStore.clear();
    expect(reportsStore.get().projectId).toBeNull();
    expect(reportsStore.get().campaigns).toEqual([]);
    expect(reportsStore.get().last).toBeNull();
  });

  it('tells its listeners about a change, once per change', () => {
    reportsStore.enter(A);
    let n = 0;
    const off = reportsStore.subscribe(() => n++);
    reportsStore.setDim('campaign');
    reportsStore.setSort({ sort: 'mql', dir: 'desc' });
    off();
    reportsStore.setDim('status');
    expect(n).toBe(2);
  });
});

describe('a late answer (M23-02, M23-16)', () => {
  beforeEach(() => reportsStore.clear());
  const keyNow = (p: string) => reportKey(p, reportsStore.get().choice);

  it("of the old client project never lands in the new one's filter list or file", () => {
    reportsStore.enter(A);
    const oldKey = keyNow(A);
    reportsStore.enter(B);
    reportsStore.learn(oldKey, answerOf(["A's campaign"]), reportsStore.generation());
    expect(reportsStore.get().campaigns).toEqual([]);
    expect(reportsStore.get().answer).toBeNull();
    expect(reportsStore.exportable(B)).toBeNull();
  });

  it('after sign-out is dropped', () => {
    reportsStore.enter(A);
    const key = keyNow(A);
    reportsStore.clear();
    reportsStore.learn(key, answerOf(['x']), reportsStore.generation());
    expect(reportsStore.get().campaigns).toEqual([]);
    expect(reportsStore.get().answer).toBeNull();
  });

  it('for an older period is dropped, so the file is never of another period', () => {
    reportsStore.enter(A);
    reportsStore.setRange({ kind: 'preset', days: 90 });
    const slow = keyNow(A);
    reportsStore.setRange({ kind: 'preset', days: 7 });
    reportsStore.learn(
      slow,
      answerOf(['ninety days'], '2026-09-27', '2026-12-26'),
      reportsStore.generation(),
    );
    expect(reportsStore.get().answer).toBeNull();
    expect(reportsStore.exportable(A)).toBeNull();
    const now = keyNow(A);
    reportsStore.learn(
      now,
      answerOf(['seven days'], '2026-12-20', '2026-12-26'),
      reportsStore.generation(),
    );
    expect(reportsStore.exportable(A)?.from).toBe('2026-12-20');
  });

  it('is not exportable while the next answer is on its way, nor for another project', () => {
    reportsStore.enter(A);
    reportsStore.learn(keyNow(A), answerOf(['x']), reportsStore.generation());
    expect(reportsStore.exportable(A)).not.toBeNull();
    expect(reportsStore.exportable(B)).toBeNull();
    reportsStore.setFilters({ source: 'meta', status: null, campaign: null });
    expect(reportsStore.exportable(A)).toBeNull(); // the choice moved, the held answer is of the old one
  });
});

describe('an answer asked for before the last sign-out (M23-16, found again by the reviewer)', () => {
  beforeEach(() => reportsStore.clear());

  it('is dropped even when the same project and period are open again for the next person', () => {
    reportsStore.enter(A);
    const key = reportKey(A, reportsStore.get().choice);
    const asked = reportsStore.generation(); // staff asked for Reports, slowly
    reportsStore.clear(); // staff signed out
    reportsStore.enter(A); // a client user of the same project opened Reports
    reportsStore.learn(key, answerOf(['Owner rows the client must not see']), asked);
    expect(reportsStore.get().answer).toBeNull();
    expect(reportsStore.get().campaigns).toEqual([]);
    expect(reportsStore.exportable(A)).toBeNull();
    // The client's own answer, asked for after the sign-out, is kept.
    reportsStore.learn(key, answerOf(['mine']), reportsStore.generation());
    expect(reportsStore.exportable(A)?.campaigns).toEqual(['mine']);
  });
});
