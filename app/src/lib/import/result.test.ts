import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CsvImportResponse } from '../../contracts/csv.ts';
import { resultTiles, skippedNotListed } from './result.ts';

const result = (already: number): CsvImportResponse => ({
  uploadId: '3f1d2c4e-0b1a-4c3d-8e5f-6a7b8c9d0e1f',
  status: 'done',
  rowCount: 60,
  summary: { created: 40, merged: 6, skipped: 12, already },
  skips: Array.from({ length: 10 }, (_, i) => ({ row: i + 2, reason: 'no_contact' as const })),
});

describe('the import result (M23-43)', () => {
  it('has a tile each for created, joined and skipped, and one for rows already there only when there are some', () => {
    expect(resultTiles(result(0)).map((x) => [x.key, x.value])).toEqual([
      ['created', '40'],
      ['merged', '6'],
      ['skipped', '12'],
    ]);
    expect(resultTiles(result(3)).map((x) => x.key)).toEqual([
      'created',
      'merged',
      'skipped',
      'already',
    ]);
  });

  it('writes a large number as the step before does, with its separator (M24)', () => {
    const big = result(0);
    big.summary.created = 1100;
    expect(resultTiles(big)[0]?.value).toBe('1,100');
  });

  it('counts the skipped rows the list could not show', () => {
    expect(skippedNotListed(result(0))).toBe(2);
  });
});

describe('the import screen, small differences (M23-43)', () => {
  const screen = readFileSync('src/app/import-leads.tsx', 'utf8');
  const file = readFileSync('src/lib/import/file.ts', 'utf8');
  const catalog = readFileSync('messages/en/integrations.json', 'utf8');

  it('offers OpenDocument files, which the web takes', () => {
    expect(file).toContain('application/vnd.oasis.opendocument.spreadsheet');
  });

  it('tells the limits before the file is chosen', () => {
    expect(screen).toContain('integrations.import.limits');
    expect(catalog).toMatch(/"limits": "[^"]*5 MB[^"]*10,000/);
  });

  it('shows the result as tiles and a list, and reads a problem or a failed import out', () => {
    expect(screen).toContain('resultTiles(');
    expect(screen).toContain('<KpiGrid');
    expect(screen).toContain('useAnnounce(');
    expect(screen).toMatch(/accessibilityLiveRegion="assertive"/);
  });
});
