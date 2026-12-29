import type { Kpi } from '../../components/ui/kpi-tile.tsx';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { t } from '../i18n/index.ts';
import { type PeriodChange, periodChange } from './dimensions.ts';
import { changeSpoken, changeText, count, rate } from './numbers.ts';

/**
 * The six totals, in the web's order: Leads, MQL, SQL, Not qualified, MQL rate, SQL rate. Each carries its change from
 * the period just before. A rate is compared with the rate of the period before (its own leads), and a period with no
 * leads has no rate to compare with.
 */
export function reportTiles(data: ReportsBreakdown): Kpi[] {
  const { totals, previous } = data;
  const days = data.perDay.length;
  const prevRate = (n: number) => (previous.leads > 0 ? n / previous.leads : null);
  const change = (current: number | null, before: number | null): PeriodChange =>
    current === null || before === null ? periodChange(0, 0) : periodChange(current, before);
  const rows: { key: string; label: string; value: string; c: PeriodChange }[] = [
    {
      key: 'leads',
      label: t('reports.col.leads'),
      value: count(totals.leads),
      c: change(totals.leads, previous.leads),
    },
    {
      key: 'mql',
      label: t('reports.col.mql'),
      value: count(totals.mql),
      c: change(totals.mql, previous.mql),
    },
    {
      key: 'sql',
      label: t('reports.col.sql'),
      value: count(totals.sql),
      c: change(totals.sql, previous.sql),
    },
    {
      key: 'notQualified',
      label: t('reports.col.notQualified'),
      value: count(totals.notQualified),
      c: change(totals.notQualified, previous.notQualified),
    },
    {
      key: 'mqlRate',
      label: t('reports.col.mqlRate'),
      value: rate(totals.mqlRate),
      c: change(totals.mqlRate, prevRate(previous.mql)),
    },
    {
      key: 'sqlRate',
      label: t('reports.col.sqlRate'),
      value: rate(totals.sqlRate),
      c: change(totals.sqlRate, prevRate(previous.sql)),
    },
  ];
  return rows.map((r) => ({
    key: r.key,
    label: r.label,
    value: r.value,
    caption: changeText(r.c, days),
    captionSpoken: changeSpoken(r.c, days),
  }));
}
