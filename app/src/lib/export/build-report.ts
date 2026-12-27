import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { t } from '../i18n/index.ts';
import { sourceName } from '../leads/source.ts';
import { buildDimensions } from '../reports/dimension-rows.ts';
import { BOM } from './csv.ts';
import { reportLabels } from './labels.ts';
import { reportsCsv } from './reports-csv.ts';

/**
 * The Reports file from the answer already on screen (M18 S2): no new request. The same rows as the cards, so the file always
 * matches what the person sees; a client user's answer has no Owner, so the file has none.
 */
export function reportCsvText(data: ReportsBreakdown): string {
  const dims = buildDimensions(data, {
    source: (s) => sourceName(s),
    status: (s) => t(`leads.status.${s as 'new' | 'mql' | 'sql' | 'not_qualified'}`),
    noCampaign: t('reports.dim.noCampaign'),
    unnamedCampaign: (tail) => t('reports.dim.unnamedCampaign', { tail }),
    unassigned: t('reports.dim.unassigned'),
  });
  return BOM + reportsCsv(dims, data.totals.leads, reportLabels());
}
