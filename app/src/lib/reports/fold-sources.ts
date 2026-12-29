// Leads by platform: the top four plus one "Other" row when there are more than five, so the rows still add up to the
// total and the chart never shows more than five bars (brand: five series at most). Input order is kept (the api sorts
// it). Ported from web/src/components/reports/ranked-bars.tsx.
export const MAX_ROWS = 5;

export type RankedRow =
  | { kind: 'source'; source: string; count: number }
  | { kind: 'other'; sources: number; count: number };

export function foldSources(rows: readonly { source: string; count: number }[]): RankedRow[] {
  const all = rows.map((r) => ({ kind: 'source' as const, source: r.source, count: r.count }));
  if (all.length <= MAX_ROWS) return all;
  const rest = all.slice(MAX_ROWS - 1);
  return [
    ...all.slice(0, MAX_ROWS - 1),
    { kind: 'other', sources: rest.length, count: rest.reduce((n, r) => n + r.count, 0) },
  ];
}
