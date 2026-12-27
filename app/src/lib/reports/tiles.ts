import type { IconName } from '../../components/ui/icon.tsx';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import type { TileLine } from '../format/overview-tiles.ts';
import { t } from '../i18n/index.ts';
import { type PeriodChange, periodChange } from './dimensions.ts';
import { changeSpoken, changeText, count, rate } from './numbers.ts';

export type ReportTile = {
  key: string;
  label: string;
  value: string;
  /** "+12.0% vs previous 30 days" */
  caption: string;
  /** What a screen reader says for the caption (the direction in words). */
  spoken: string;
  icon: IconName;
  line: TileLine;
};

const LINES: TileLine[] = ['blue', 'violet', 'rose'];

/**
 * The six totals, in the web's order: Leads, MQL, SQL, Not qualified, MQL rate, SQL rate. Each carries its change from
 * the period just before. A rate is compared with the rate of the period before (its own leads), and a period with no
 * leads has no rate to compare with.
 */
export function reportTiles(data: ReportsBreakdown): ReportTile[] {
  const { totals, previous } = data;
  const days = data.perDay.length;
  const prevRate = (n: number) => (previous.leads > 0 ? n / previous.leads : null);
  const change = (current: number | null, before: number | null): PeriodChange =>
    current === null || before === null ? periodChange(0, 0) : periodChange(current, before);
  const rows: { key: string; label: string; value: string; c: PeriodChange; icon: IconName }[] = [
    {
      key: 'leads',
      label: t('reports.col.leads'),
      value: count(totals.leads),
      c: change(totals.leads, previous.leads),
      icon: 'leads',
    },
    {
      key: 'mql',
      label: t('reports.col.mql'),
      value: count(totals.mql),
      c: change(totals.mql, previous.mql),
      icon: 'filter',
    },
    {
      key: 'sql',
      label: t('reports.col.sql'),
      value: count(totals.sql),
      c: change(totals.sql, previous.sql),
      icon: 'check',
    },
    {
      key: 'notQualified',
      label: t('reports.col.notQualified'),
      value: count(totals.notQualified),
      c: change(totals.notQualified, previous.notQualified),
      icon: 'close',
    },
    {
      key: 'mqlRate',
      label: t('reports.col.mqlRate'),
      value: rate(totals.mqlRate),
      c: change(totals.mqlRate, prevRate(previous.mql)),
      icon: 'filter',
    },
    {
      key: 'sqlRate',
      label: t('reports.col.sqlRate'),
      value: rate(totals.sqlRate),
      c: change(totals.sqlRate, prevRate(previous.sql)),
      icon: 'check',
    },
  ];
  return rows.slice(0, 6).map((r, i) => ({
    key: r.key,
    label: r.label,
    value: r.value,
    caption: changeText(r.c, days),
    spoken: changeSpoken(r.c, days),
    icon: r.icon,
    line: LINES[i % LINES.length] ?? 'blue',
  }));
}
