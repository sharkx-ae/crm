import { type SQL, sql } from 'drizzle-orm';
import type { Source } from '../../contracts/common.ts';

export type ReportSpan = 7 | 30 | 90;

export type ReportFilter = { from?: string; to?: string; source?: Source };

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
  return sql`
    b as (
      select p.timezone as tz, (${now.toISOString()}::timestamptz at time zone p.timezone)::date as today
      from projects p where p.id = ${projectId}
    ),
    w as (
      select l.id, l.contact_id, l.created_at, l.status, l.source, l.campaign,
        (l.created_at at time zone b.tz)::date as day
      from leads l, b
      where l.project_id = ${projectId} and not l.is_test
        and l.created_at >= ((${first})::timestamp at time zone b.tz)
        and l.created_at < (((${last}) + 1)::timestamp at time zone b.tz)
        ${filter.source ? sql`and l.source = ${filter.source}` : sql``}
    )`;
}
