// The Reports breakdown cards (R14): rows, the change against the period before, and sorting. Pure, so the screen and
// its tests share one reading of it. Ported from web/src/lib/reports/dimensions.ts; only counts and rates cross this
// file, labels are already translated.

export type DimKey = 'source' | 'campaign' | 'owner' | 'status';

/** Where a tap on a row goes: the Leads list with this one filter. Absent: the row is not a button. */
export type DimOpen = { kind: 'source' | 'status' | 'campaign' | 'owner'; value: string };

export type DimRow = {
  key: string;
  label: string;
  open?: DimOpen;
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

/** What the change line and the tile captions say. `none`: nothing to compare with (a zero previous period). */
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

/**
 * The columns the "Sort by" sheet offers. The web has one more, Share, which orders rows exactly as Leads does and is
 * not drawn on a card.
 */
export const DIM_SORT_KEYS = [
  'leads',
  'name',
  'mql',
  'sql',
  'notQualified',
  'mqlRate',
  'sqlRate',
  'medianReply',
  'change',
] as const;
export type DimSortKey = (typeof DIM_SORT_KEYS)[number];
export type SortDir = 'asc' | 'desc';
/** No sort keeps the api's order (most leads first). */
export type DimSort = { sort: DimSortKey | ''; dir: SortDir };
export const NO_SORT: DimSort = { sort: '', dir: 'desc' };

/** Names read A to Z first; every count reads high to low first. */
export const firstDir = (key: DimSortKey): SortDir => (key === 'name' ? 'asc' : 'desc');

/** What a tap on a sort choice does: choose it, or flip it when it is already the one shown. */
export function chooseSort(current: DimSort, key: DimSortKey): DimSort {
  const shown = current.sort || 'leads';
  if (shown !== key) return { sort: key, dir: firstDir(key) };
  const dir: SortDir = current.sort === '' ? 'desc' : current.dir;
  return { sort: key, dir: dir === 'asc' ? 'desc' : 'asc' };
}

/** The number a column sorts by (null sorts last in both directions). */
export function sortValue(row: DimRow, key: DimSortKey): string | number | null {
  switch (key) {
    case 'name':
      return row.label;
    case 'leads':
      return row.leads;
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

/** Sorts a copy. No sort keeps the api's order. Ties keep that order too (the sort is stable). */
export function sortDimRows(rows: readonly DimRow[], sort: DimSort): DimRow[] {
  if (!sort.sort) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const key = sort.sort;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    if (typeof x === 'string' || typeof y === 'string') {
      return sign * collator.compare(String(x), String(y));
    }
    return sign * (x - y);
  });
}

/** The cards show this many rows first; "Show all" adds the rest. */
export const TOP_ROWS = 10;
