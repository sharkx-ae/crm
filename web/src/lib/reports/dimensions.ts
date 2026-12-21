import type { Sort } from '../sort.ts';

// The Reports dimension table (R14): rows, the change against the period before, and sorting. Pure, so the table and
// its tests share one reading of it. Only counts and rates cross this file; labels are already translated.

export type DimKey = 'source' | 'campaign' | 'owner' | 'status';

export type DimRow = {
  key: string;
  label: string;
  /** A tooltip for the label (the full id of an unnamed campaign). */
  title?: string;
  href?: string;
  leads: number;
  new: number;
  mql: number;
  sql: number;
  notQualified: number;
  mqlRate: number;
  sqlRate: number;
  medianReplyMin: number | null;
  previousLeads: number;
};

/** What the Change column and the tile captions say. `none`: nothing to compare with (a zero previous period). */
export type PeriodChange =
  | { kind: 'none' }
  | { kind: 'same' }
  | { kind: 'up' | 'down'; ratio: number };

/** Current against previous. A zero previous value has no ratio, so it is `none`, never infinity. */
export function periodChange(current: number, previous: number): PeriodChange {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return { kind: 'none' };
  }
  const ratio = (current - previous) / previous;
  if (ratio === 0) return { kind: 'same' };
  return { kind: ratio > 0 ? 'up' : 'down', ratio: Math.abs(ratio) };
}

/** The signed ratio a sort uses: up is positive, down negative, same 0, none null. */
export function changeValue(c: PeriodChange): number | null {
  if (c.kind === 'none') return null;
  if (c.kind === 'same') return 0;
  return c.kind === 'up' ? c.ratio : -c.ratio;
}

export const DIM_SORT_KEYS = [
  'name',
  'leads',
  'share',
  'mql',
  'sql',
  'notQualified',
  'mqlRate',
  'sqlRate',
  'medianReply',
  'change',
] as const;
export type DimSortKey = (typeof DIM_SORT_KEYS)[number];

/** The number a column sorts by (null sorts last in both directions). */
export function sortValue(row: DimRow, key: DimSortKey, total: number): string | number | null {
  switch (key) {
    case 'name':
      return row.label;
    case 'leads':
      return row.leads;
    case 'share':
      return total > 0 ? row.leads / total : 0;
    case 'mql':
      return row.mql;
    case 'sql':
      return row.sql;
    case 'notQualified':
      return row.notQualified;
    case 'mqlRate':
      return row.mqlRate;
    case 'sqlRate':
      return row.sqlRate;
    case 'medianReply':
      return row.medianReplyMin;
    case 'change':
      return changeValue(periodChange(row.leads, row.previousLeads));
  }
}

/** Sorts a copy. No sort keeps the api's order (most leads first). Ties keep that order too (the sort is stable). */
export function sortDimRows(
  rows: readonly DimRow[],
  sort: Sort<DimSortKey>,
  total: number,
  locale: string,
): DimRow[] {
  if (!sort.sort) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const key = sort.sort;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, key, total);
    const y = sortValue(b, key, total);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    if (typeof x === 'string' || typeof y === 'string') {
      return sign * collator.compare(String(x), String(y));
    }
    return sign * (x - y);
  });
}

/** The table shows this many rows first; "Show all" adds the rest. */
export const TOP_ROWS = 10;
