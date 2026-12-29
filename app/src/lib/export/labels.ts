import { t } from '../i18n/index.ts';
import type { LeadCsvLabels } from './csv.ts';
import type { ReportsCsvLabels } from './reports-csv.ts';

// The words in the exported files. They are the web's (leads.export.columns and reports.breakdown.*), in English, so the
// phone's file and the web's file have the same header whatever the app's language is today.
export const leadColumns = (): LeadCsvLabels => ({
  name: t('reports.export.columns.name'),
  phone: t('reports.export.columns.phone'),
  email: t('reports.export.columns.email'),
  source: t('reports.export.columns.source'),
  campaign: t('reports.export.columns.campaign'),
  status: t('reports.export.columns.status'),
  reason: t('reports.export.columns.reason'),
  owner: t('reports.export.columns.owner'),
  received: t('reports.export.columns.received'),
});

export const reportLabels = (): ReportsCsvLabels => ({
  dimension: t('reports.export.report.dimension'),
  name: t('reports.export.report.name'),
  leads: t('reports.export.report.leads'),
  share: t('reports.export.report.share'),
  new: t('reports.export.report.new'),
  mql: t('reports.export.report.mql'),
  sql: t('reports.export.report.sql'),
  notQualified: t('reports.export.report.notQualified'),
  mqlRate: t('reports.export.report.mqlRate'),
  sqlRate: t('reports.export.report.sqlRate'),
  medianReply: t('reports.export.report.medianReply'),
  change: t('reports.export.report.change'),
  up: t('reports.export.report.up'),
  down: t('reports.export.report.down'),
  same: t('reports.export.report.same'),
  dimensions: {
    source: t('reports.export.report.source'),
    campaign: t('reports.export.report.campaign'),
    owner: t('reports.export.report.owner'),
    status: t('reports.export.report.status'),
  },
});
