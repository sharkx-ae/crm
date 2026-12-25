import type { LeadStatus, Role, Source } from '../../contracts/common.ts';
import type { OverviewResponse, ReportsBreakdown } from '../../contracts/reports.ts';
import { type LeadRow, leadViewFor, toWaitingLead, visibleTo } from '../leads/projection.ts';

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
  byStatus?: StaffOverview['byStatus'];
  sourceQuality?: StaffOverview['sourceQuality'];
  /** Recent real leads; the rows may carry more than the allowlist, so each is copied field by field. */
  recent?: RecentInput[];
  /** Staff only; ignored for a client. */
  attention?: StaffOverview['attention'];
  waitingCount: number;
  waiting: LeadRow[];
};

type RecentInput = Omit<StaffOverview['recent'][number], 'createdAt'> & {
  createdAt: Date | string;
};

const toRecent = (r: RecentInput) => ({
  id: r.id,
  name: r.name,
  source: r.source,
  campaign: r.campaign,
  status: r.status,
  createdAt: typeof r.createdAt === 'string' ? r.createdAt : r.createdAt.toISOString(),
});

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
    byStatus: {
      new: data.byStatus?.new ?? 0,
      mql: data.byStatus?.mql ?? 0,
      sql: data.byStatus?.sql ?? 0,
      notQualified: data.byStatus?.notQualified ?? 0,
    },
    sourceQuality: (data.sourceQuality ?? []).map((q) => ({
      source: q.source,
      leads: q.leads,
      mql: q.mql,
      sql: q.sql,
    })),
    recent: (data.recent ?? []).map(toRecent),
  };
  if (leadViewFor(session) === 'staff') {
    return {
      view: 'staff',
      kpis,
      ...series,
      attention: {
        slowReplies: data.attention?.slowReplies ?? 0,
        overdueTasks: data.attention?.overdueTasks ?? 0,
      },
    };
  }
  return {
    view: 'client',
    kpis: { ...kpis, waiting: data.waitingCount },
    ...series,
    waiting: data.waiting.filter((r) => visibleTo('client', r)).map(toWaitingLead),
  };
}

// F13b. Staff and client get the same fields, except `byOwner` (R14), which only staff get. Copied one by one so a
// column the query selects (owner, stage, a test flag) cannot ride along. SQL rate is sql / leads; MQL is the status count.

type QualityCounts = {
  leads: number;
  new: number;
  mql: number;
  sql: number;
  notQualified: number;
};
type Extra = { medianReplyMin: number | null };
/** The same dimension in the period just before: leads by row key (R14, for the Change column). */
type Before = Map<string | null, number>;

export type BreakdownData = {
  range: ReportsBreakdown['range'];
  totals: QualityCounts;
  previous: QualityCounts;
  previousPerDay: number[];
  perDay: ReportsBreakdown['perDay'];
  byHour: number[];
  byWeekday: number[];
  response: ReportsBreakdown['response'];
  campaigns: string[];
  custom: boolean;
  from: string;
  to: string;
  bySource: ({ key: Source } & QualityCounts & Extra)[];
  byCampaign: ({ key: string | null } & QualityCounts & Extra)[];
  byStatus: ({ key: LeadStatus } & QualityCounts & Extra)[];
  byOwner: ({ key: string | null; name: string | null } & QualityCounts & Extra)[];
  before: { sources: Before; campaigns: Before; statuses: Before; owners: Before };
};

const quality = (row: QualityCounts & Extra & { key: string | null }, before: Before) => ({
  leads: row.leads,
  new: row.new,
  mql: row.mql,
  sql: row.sql,
  notQualified: row.notQualified,
  mqlRate: row.mql / row.leads,
  sqlRate: row.sql / row.leads,
  medianReplyMin: row.medianReplyMin ?? null,
  previousLeads: before.get(row.key) ?? 0,
});

/** A campaign value that is only digits is an id (Google sends no name). It is never shown as a label. */
const isCampaignId = (value: string) => /^\d+$/.test(value);

export function projectBreakdown(
  data: BreakdownData,
  session: { role: Role } = { role: 'client' },
): ReportsBreakdown {
  const out: ReportsBreakdown = {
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
    previous: {
      leads: data.previous.leads,
      mql: data.previous.mql,
      sql: data.previous.sql,
      notQualified: data.previous.notQualified,
    },
    previousPerDay: data.previousPerDay,
    perDay: data.perDay,
    byHour: data.byHour,
    byWeekday: data.byWeekday,
    response: {
      medianMin: data.response.medianMin,
      p90Min: data.response.p90Min,
      replied: data.response.replied,
      buckets: { ...data.response.buckets },
    },
    campaigns: data.campaigns,
    custom: data.custom,
    from: data.from,
    to: data.to,
    bySource: data.bySource.map((row) => ({
      source: row.key,
      ...quality(row, data.before.sources),
    })),
    byCampaign: data.byCampaign.map((row) => ({
      campaign: row.key,
      campaignName: row.key && !isCampaignId(row.key) ? row.key : null,
      campaignId: row.key && isCampaignId(row.key) ? row.key : null,
      ...quality(row, data.before.campaigns),
    })),
    byStatus: data.byStatus.map((row) => ({
      status: row.key,
      ...quality(row, data.before.statuses),
    })),
  };
  // Owners are per-manager data: only staff get them (CONTRACTS section 1; the field is absent, not empty, for a client).
  if (leadViewFor(session) === 'staff') {
    out.byOwner = data.byOwner.map((row) => ({
      ownerId: row.key,
      ownerName: row.name,
      ...quality(row, data.before.owners),
    }));
  }
  return out;
}
