// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso, leadStatus, source } from './common.ts';
import { waitingLeadRow } from './leads.ts';

// F13a S1 (web plan §4.5). Buckets and "new today" are in the project's time zone; test leads are excluded.
const count = z.number().int().nonnegative();
const rate = z.number().min(0).max(1).nullable();
const baseKpis = {
  leads30: count,
  newToday: count,
  medianFirstReplyMin: z.number().nonnegative().nullable(),
  mqlRate: rate,
  sqlRate: rate,
};
const series = {
  perDay: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), count })).length(30),
  bySource: z.array(z.object({ source, count })),
  // R13 (additive, defaults keep older payloads valid). Counts only, no per-manager data; test leads never count.
  byStatus: z
    .object({ new: count, mql: count, sql: count, notQualified: count })
    .default({ new: 0, mql: 0, sql: 0, notQualified: 0 }),
  sourceQuality: z.array(z.object({ source, leads: count, mql: count, sql: count })).default([]),
  recent: z
    .array(
      z
        .object({
          id: z.uuid(),
          name: z.string().nullable(),
          source,
          campaign: z.string().nullable(),
          status: leadStatus,
          createdAt: iso,
        })
        .strict(),
    )
    .max(10)
    .default([]),
};

// The client shape adds the waiting-for-review tile and list; neither role gets per-manager data.
export const overviewResponse = z.discriminatedUnion('view', [
  z.object({
    view: z.literal('staff'),
    kpis: z.object(baseKpis),
    ...series,
    // R13: staff only. New leads past the first-reply target with no reply, and open tasks past their due time.
    attention: z
      .object({ slowReplies: count, overdueTasks: count })
      .default({ slowReplies: 0, overdueTasks: 0 }),
  }),
  z.object({
    view: z.literal('client'),
    kpis: z.object({ ...baseKpis, waiting: count }),
    ...series,
    waiting: z.array(waitingLeadRow),
  }),
]);

export type OverviewResponse = z.infer<typeof overviewResponse>;

// F13b. Last 7, 30 or 90 local calendar days. One shape for staff and client: no owner, stage,
// notes, events, tasks or per-manager data. `campaign: null` is the "(no campaign)" bucket.
export const reportRange = z.union([z.literal(7), z.literal(15), z.literal(30), z.literal(90)]);
/** The `campaign` filter value that means "leads with no campaign". */
export const NO_CAMPAIGN = '__none__';
const quality = {
  leads: count,
  new: count,
  mql: count,
  sql: count,
  notQualified: count,
  mqlRate: z.number().min(0).max(1),
  // A row always has at least one lead, so the rate is a number. Null is the empty-window case, which has no row.
  sqlRate: z.number().min(0).max(1),
};
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// R14: every dimension row also carries the median first reply (whole minutes, null when no lead in the row was answered
// on WhatsApp) and the leads of the same row in the period just before (for the "Change" column).
const dimQuality = {
  ...quality,
  medianReplyMin: z.number().nonnegative().nullable(),
  previousLeads: count,
};

// `from` and `to` (both, local days, at most 366 apart) replace `range`; `source` narrows every row.
export const reportsQuery = z
  .object({
    projectId: z.uuid(),
    range: z.coerce.number().pipe(reportRange).default(30),
    from: day.optional(),
    to: day.optional(),
    source: source.optional(),
    status: leadStatus.optional(),
    campaign: z.string().trim().min(1).max(200).optional(),
  })
  .refine((q) => (q.from === undefined) === (q.to === undefined), { path: ['to'] })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { path: ['to'] })
  .refine((q) => !q.from || !q.to || Date.parse(q.to) - Date.parse(q.from) <= 365 * 864e5, {
    path: ['to'],
  });

export const reportsBreakdown = z.object({
  range: reportRange,
  /** True when `from` and `to` were asked for; then `range` is only the default. */
  custom: z.boolean(),
  from: day,
  to: day,
  // The whole window in one line, and the same number of days just before it (for "vs the period before").
  totals: z.object({
    leads: count,
    new: count,
    mql: count,
    sql: count,
    notQualified: count,
    mqlRate: z.number().min(0).max(1).nullable(),
    sqlRate: z.number().min(0).max(1).nullable(),
  }),
  previous: z.object({ leads: count, mql: count, sql: count, notQualified: count }),
  /** Leads per local day of the period just before, zero-filled, as many days as `perDay` (R14: the dashed line). */
  previousPerDay: z.array(count),
  /** Leads per local day, zero-filled, oldest first. */
  perDay: z.array(z.object({ date: day, count })),
  /** Leads by local hour of arrival, 0 to 23. */
  byHour: z.array(count).length(24),
  /** Every campaign in the window (ignoring the campaign, source and status filters), for the filter's list. */
  campaigns: z.array(z.string()),
  /** Leads by local weekday, Monday first (R14). */
  byWeekday: z.array(count).length(7),
  /** First reply on WhatsApp (R14), for the leads of the window that were answered. Same rule as the Overview's median. */
  response: z.object({
    medianMin: z.number().nonnegative().nullable(),
    p90Min: z.number().nonnegative().nullable(),
    replied: count,
    /** Under 5 minutes, 5 to 30 minutes, 30 minutes to 2 hours, over 2 hours. */
    buckets: z.object({ fast: count, quick: count, slow: count, late: count }),
  }),
  bySource: z.array(z.object({ source, ...dimQuality })),
  /**
   * `campaign` is what the lead stored (the filter value). `campaignName` is that value when it is a name; `campaignId`
   * is that value when it is only digits (an id, e.g. from Google). A person never sees an id as a label (R14).
   */
  byCampaign: z.array(
    z.object({
      campaign: z.string().min(1).nullable(),
      campaignName: z.string().min(1).nullable(),
      campaignId: z.string().min(1).nullable(),
      ...dimQuality,
    }),
  ),
  /** One row per status that has leads, in funnel order (R14). */
  byStatus: z.array(z.object({ status: leadStatus, ...dimQuality })),
  /** Staff only (R14): absent for a client. `ownerId: null` is the unassigned bucket. */
  byOwner: z
    .array(
      z.object({ ownerId: z.uuid().nullable(), ownerName: z.string().nullable(), ...dimQuality }),
    )
    .optional(),
});

export type ReportsQuery = z.infer<typeof reportsQuery>;
export type ReportsBreakdown = z.infer<typeof reportsBreakdown>;
