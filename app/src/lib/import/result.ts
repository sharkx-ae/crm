import type { CsvImportResponse } from '../../contracts/csv.ts';
import { t } from '../i18n/index.ts';
import { count } from '../reports/numbers.ts';

// The finished import as the screen shows it (M23-43): number tiles and a list of the skipped rows, as the mockup has.

export type ResultTile = {
  key: 'created' | 'merged' | 'skipped' | 'already';
  label: string;
  value: string;
};

/** Created, joined and skipped always; "already there" only when some rows were. */
export function resultTiles(result: CsvImportResponse): ResultTile[] {
  const { summary } = result;
  const tiles: ResultTile[] = [
    {
      key: 'created',
      label: t('integrations.import.tile.created'),
      value: count(summary.created),
    },
    { key: 'merged', label: t('integrations.import.tile.merged'), value: count(summary.merged) },
    {
      key: 'skipped',
      label: t('integrations.import.tile.skipped'),
      value: count(summary.skipped),
    },
  ];
  if (summary.already > 0)
    tiles.push({
      key: 'already',
      label: t('integrations.import.tile.already'),
      value: count(summary.already),
    });
  return tiles;
}

/** Skipped rows the list could not show (the api lists the first 50). */
export const skippedNotListed = (result: CsvImportResponse): number =>
  Math.max(0, result.summary.skipped - result.skips.length);
