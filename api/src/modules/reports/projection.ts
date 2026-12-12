import type { Role, Source } from '../../contracts/common.ts';
import type { OverviewResponse, ReportsBreakdown } from '../../contracts/reports.ts';
import { type LeadRow, leadViewFor, toClientLead, visibleTo } from '../leads/projection.ts';

// Client-safe projection for the overview (F10a S3; F13a fills the numbers). Neither role gets per-manager data;
// the client shape adds the "waiting for review" tile and list, with leads in the client allowlist only. Everything
// is copied field by field, so a number or a breakdown the query adds never reaches a response by itself.

type StaffOverview = Extract<OverviewResponse, { view: 'staff' }>;

/**
 * What the overview query computes, before the role decides the shape. Waiting = unreviewed (status 'new'), real
 * leads only (`hideTestLeads('client')`): `waitingCount` is the full count for the tile, `waiting` the short list.
 */
export type OverviewData = {
  kpis: StaffOverview['kpis'];
  perDay: StaffOverview['perDay'];
  bySource: StaffOverview['bySource'];
  waitingCount: number;
  waiting: LeadRow[];
};

export function projectOverview(session: { role: Role }, data: OverviewData): OverviewResponse {
  const kpis = {
    leads30: data.kpis.leads30,
    newToday: data.kpis.newToday,
    medianFirstReplyMin: data.kpis.medianFirstReplyMin,
    mqlRate: data.kpis.mqlRate,
    sqlRate: data.kpis.sqlRate,
  };
  const series = {
    perDay: data.perDay.map((d) => ({ date: d.date, count: d.count })),
    bySource: data.bySource.map((s) => ({ source: s.source, count: s.count })),
  };
  if (leadViewFor(session) === 'staff') return { view: 'staff', kpis, ...series };
  return {
    view: 'client',
    kpis: { ...kpis, waiting: data.waitingCount },
    ...series,
    waiting: data.waiting.filter((r) => visibleTo('client', r)).map(toClientLead),
  };
}

// F13b. Staff and client get the same fields. Copied one by one so a column the query selects
// (owner, stage, a test flag) cannot ride along. SQL rate is sql / leads; MQL is the status count.

type QualityCounts = {
  leads: number;
  new: number;
  mql: number;
  sql: number;
  notQualified: number;
};

export type BreakdownData = {
  range: ReportsBreakdown['range'];
  totals: QualityCounts;
  previous: Pick<QualityCounts, 'leads' | 'mql' | 'sql'>;
  perDay: ReportsBreakdown['perDay'];
  byHour: number[];
  campaigns: string[];
  custom: boolean;
  from: string;
  to: string;
  bySource: ({ source: Source } & QualityCounts)[];
  byCampaign: ({ campaign: string | null } & QualityCounts)[];
};

const quality = (row: QualityCounts) => ({
  leads: row.leads,
  new: row.new,
  mql: row.mql,
  sql: row.sql,
  notQualified: row.notQualified,
  mqlRate: row.mql / row.leads,
  sqlRate: row.sql / row.leads,
});

export function projectBreakdown(data: BreakdownData): ReportsBreakdown {
  return {
    range: data.range,
    totals: {
      leads: data.totals.leads,
      new: data.totals.new,
      mql: data.totals.mql,
      sql: data.totals.sql,
      notQualified: data.totals.notQualified,
      mqlRate: data.totals.leads ? data.totals.mql / data.totals.leads : null,
      sqlRate: data.totals.leads ? data.totals.sql / data.totals.leads : null,
    },
    previous: { leads: data.previous.leads, mql: data.previous.mql, sql: data.previous.sql },
    perDay: data.perDay,
    byHour: data.byHour,
    campaigns: data.campaigns,
    custom: data.custom,
    from: data.from,
    to: data.to,
    bySource: data.bySource.map((row) => ({ source: row.source, ...quality(row) })),
    byCampaign: data.byCampaign.map((row) => ({ campaign: row.campaign, ...quality(row) })),
  };
}
