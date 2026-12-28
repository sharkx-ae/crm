import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxAfterQuery, needsQuery, searchWords } from './search-box.ts';

describe('the Leads search box (M23-24)', () => {
  it('searches the trimmed words', () => {
    expect(searchWords('  anna  ')).toBe('anna');
  });

  it('keeps the space the person typed after a word when the list catches up', () => {
    expect(boxAfterQuery('anna ', 'anna')).toBe('anna ');
    expect(boxAfterQuery('anna k', 'anna k')).toBe('anna k');
  });

  it('follows the list when its query is changed from outside', () => {
    expect(boxAfterQuery('anna ', '')).toBe('');
    expect(boxAfterQuery('', 'meta')).toBe('meta');
  });

  it('does not ask for a new query when only spaces were added', () => {
    expect(needsQuery('anna ', 'anna')).toBe(false);
    expect(needsQuery('anna k', 'anna')).toBe(true);
    expect(needsQuery('   ', '')).toBe(false);
  });

  it('the screen uses them, not a plain copy of the query into the box', () => {
    const src = readFileSync('src/app/(tabs)/leads.tsx', 'utf8');
    expect(src).toContain('boxAfterQuery(');
    expect(src).toContain('needsQuery(');
    expect(src).not.toContain('setSearch(filters.q)');
  });
});
