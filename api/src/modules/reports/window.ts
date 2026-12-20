import { type SQL, sql } from 'drizzle-orm';
import type { LeadStatus, Source } from '../../contracts/common.ts';
import { NO_CAMPAIGN } from '../../contracts/reports.ts';
import { effectiveSourceOf } from '../leads/index.ts';

export type ReportSpan = 7 | 15 | 30 | 90;

export type ReportFilter = {
  from?: string;
  to?: string;
  source?: Source;
  status?: LeadStatus;
  /** A campaign name, or NO_CAMPAIGN for leads without one. */
  campaign?: string;
};

/** First and last local day of the window (SQL date expressions over CTE `b`). */
export function windowDays(spanDays: ReportSpan, filter: ReportFilter = {}) {
  const offset = spanDays - 1;
  return {
    first: filter.from ? sql`${filter.from}::date` : sql`(b.today - ${sql.raw(String(offset))})`,
    last: filter.to ? sql`${filter.to}::date` : sql`b.today`,
  };
}

/**
 * CTE `b` (the client's zone and today) and `w` (real leads in the last `spanDays` local calendar days,
 * today included). Bounds are computed once and compared to `created_at`, so `leads_project_created_idx`
 * can serve the filter. Test leads are excluded for every role. The offset is inlined (not a parameter)
 * so Postgres sees `date - integer`, the same form the Overview has always used.
 */
export function reportWindow(
  projectId: string,
  now: Date,
  spanDays: ReportSpan,
  filter: ReportFilter = {},
): SQL {
  const { first, last } = windowDays(spanDays, filter);
  // The effective source (see leads/effective-source.ts): a website lead from an ad counts under its ad platform.
  const source = effectiveSourceOf(sql.raw('l.source'), sql.raw('l.attribution'));
  return sql`
    b as (
      select p.timezone as tz, (${now.toISOString()}::timestamptz at time zone p.timezone)::date as today
      from projects p where p.id = ${projectId}
    ),
    w as (
      select l.id, l.contact_id, l.created_at, l.status, l.owner_id, ${source} as source, l.campaign,
        (l.created_at at time zone b.tz)::date as day
      from leads l, b
      where l.project_id = ${projectId} and not l.is_test
        and l.created_at >= ((${first})::timestamp at time zone b.tz)
        and l.created_at < (((${last}) + 1)::timestamp at time zone b.tz)
        ${filter.source ? sql`and ${source} = ${filter.source}` : sql``}
        ${filter.status ? sql`and l.status = ${filter.status}` : sql``}
        ${
          filter.campaign === NO_CAMPAIGN
            ? sql`and nullif(btrim(l.campaign), '') is null`
            : filter.campaign
              ? sql`and nullif(btrim(l.campaign), '') = ${filter.campaign}`
              : sql``
        }
    )`;
}
