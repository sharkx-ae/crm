import { beforeEach, describe, expect, it } from 'vitest';
import { reportsStore } from './reports-store.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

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
    reportsStore.learn(['Two-bedroom launch'], { from: '2026-10-01', to: '2026-12-26' });
    reportsStore.enter(B);
    expect(reportsStore.get().choice.range).toEqual({ kind: 'preset', days: 30 });
    expect(reportsStore.get().campaigns).toEqual([]);
    expect(reportsStore.get().projectId).toBe(B);
  });

  it('are emptied at sign-out', () => {
    reportsStore.enter(A);
    reportsStore.learn(['x'], { from: '2026-10-01', to: '2026-10-02' });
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
