import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_FILTERS, onlyFilter } from './filters.ts';

describe('onlyFilter (M23-23)', () => {
  it('sets the one filter the tap is about on top of no filters', () => {
    expect(onlyFilter({ tab: 'unreviewed' })).toEqual({ ...NO_FILTERS, tab: 'unreviewed' });
    expect(onlyFilter({ source: 'meta' })).toEqual({ ...NO_FILTERS, source: 'meta' });
  });

  it('never carries a search, an owner or dates over', () => {
    const out = onlyFilter({ tab: 'unreviewed' });
    expect(out.q).toBe('');
    expect(out.owner).toBeNull();
    expect(out.received).toBe('all');
  });
});

describe('what opens Leads from another screen', () => {
  it('Overview opens it through onlyFilter, for a number and for a source', () => {
    const src = readFileSync('src/app/(tabs)/overview.tsx', 'utf8');
    expect(src).toContain('set(onlyFilter({ tab }))');
    expect(src).toContain('set(onlyFilter({ source }))');
  });

  it('Reports opens it through onlyFilter too', () => {
    expect(readFileSync('src/app/reports.tsx', 'utf8')).toContain('onlyFilter(');
  });
});
