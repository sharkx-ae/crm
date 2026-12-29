import type { BuiltDimension } from '../reports/dimension-rows.ts';
import { periodChange } from '../reports/dimensions.ts';
import { toCsv } from './csv.ts';

// The Reports file (M18 S2, R14). Ported from web/src/lib/reports/csv.ts: every dimension table the role can see, one after
// the other, each row starting with the dimension's name. The columns follow the table on screen. Rates are percentages
// with one decimal; the change is empty when the period before had no leads (never "Infinity").

export type ReportsCsvLabels = {
  dimension: string;
  name: string;
  leads: string;
  share: string;
  new: string;
  mql: string;
  sql: string;
  notQualified: string;
  mqlRate: string;
  sqlRate: string;
  medianReply: string;
  change: string;
  /** The words in the Change column: "Up 12.5%", "Down 12.5%", "Same". */
  up: string;
  down: string;
  same: string;
  dimensions: Record<string, string>;
};

const pct = (r: number) => `${(Math.round(r * 1000) / 10).toFixed(1)}%`;

export function reportsCsv(
  dimensions: readonly BuiltDimension[],
  total: number,
  labels: ReportsCsvLabels,
): string {
  const rows: string[][] = [
    [
      labels.dimension,
      labels.name,
      labels.leads,
      labels.share,
      labels.new,
      labels.mql,
      labels.sql,
      labels.notQualified,
      labels.mqlRate,
      labels.sqlRate,
      labels.medianReply,
      labels.change,
    ],
  ];
  for (const d of dimensions) {
    for (const r of d.rows) {
      const c = periodChange(r.leads, r.previousLeads);
      // Words, not a sign: a cell that starts with + or - is read as a formula by a spreadsheet (csvField quotes it).
      const change =
        c.kind === 'up'
          ? `${labels.up} ${pct(c.ratio)}`
          : c.kind === 'down'
            ? `${labels.down} ${pct(c.ratio)}`
            : c.kind === 'same'
              ? labels.same
              : '';
      rows.push([
        labels.dimensions[d.key] ?? d.key,
        r.label,
        String(r.leads),
        total > 0 ? pct(r.leads / total) : '',
        String(r.new),
        String(r.mql),
        String(r.sql),
        String(r.notQualified),
        pct(r.mqlRate),
        pct(r.sqlRate),
        r.medianReplyMin === null ? '' : String(r.medianReplyMin),
        change,
      ]);
    }
  }
  return toCsv(rows);
}
