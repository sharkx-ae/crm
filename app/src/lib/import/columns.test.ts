import { describe, expect, it } from 'vitest';
import type { CsvStageResponse } from '../../contracts/csv.ts';
import { csvTarget } from '../../contracts/csv.ts';
import { columnRows, targetLabel } from './columns.ts';

const stage = (suggested: CsvStageResponse['suggested'], headers: string[]): CsvStageResponse => ({
  uploadId: '3f1d2c4e-0b1a-4c3d-8e5f-6a7b8c9d0e1f',
  headers,
  sample: [],
  suggested,
  rowCount: 2,
});

describe('columns of the file and where they go (M23-40)', () => {
  it('lists every column in the file order with its target', () => {
    const rows = columnRows(
      stage({ 'Full name': 'name', Mobile: 'mobile' }, ['Full name', 'Mobile']),
    );
    expect(rows.map((r) => [r.header, r.target])).toEqual([
      ['Full name', 'name'],
      ['Mobile', 'mobile'],
    ]);
  });

  it('keeps a column the api did not name as an extra field, and a repeated name twice', () => {
    const rows = columnRows(stage({}, ['Stand visited', 'Stand visited']));
    expect(rows.map((r) => r.target)).toEqual(['custom', 'custom']);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });

  it('has words for every target the api can suggest, and says Phone for a mobile', () => {
    for (const target of csvTarget.options)
      expect(targetLabel(target)).not.toMatch(/^integrations\./);
    expect(targetLabel('mobile')).toBe(targetLabel('phone'));
    expect(targetLabel('custom')).not.toBe(targetLabel('ignore'));
  });
});
