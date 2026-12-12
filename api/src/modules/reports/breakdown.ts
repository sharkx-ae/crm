import { sql } from 'drizzle-orm';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { assertCan } from '../leads/access.ts';
import { projectBreakdown } from './projection.ts';
import { type ReportFilter, type ReportSpan, reportWindow, windowDays } from './window.ts';

// GET /reports/breakdown (F13b). Same window as the Overview, for 7, 30 or 90 local days.
// Read-only, one withTenant transaction, never cached. Test leads are excluded for every role.

type Counts = { leads: number; new: number; mql: number; sql: number; notQualified: number };
type SourceAgg = { source: ReportsBreakdown['bySource'][number]['source'] } & Counts;
type CampaignAgg = { campaign: string | null } & Counts;
type BreakdownAggRow = {
  from_day: string;
  today: string;
  sources: SourceAgg[] | null;
  campaigns: CampaignAgg[] | null;
};

const COUNTS = sql`
  count(*)::int as leads,
  (count(*) filter (where w.status = 'new'))::int as new,
  (count(*) filter (where w.status = 'mql'))::int as mql,
  (count(*) filter (where w.status = 'sql'))::int as sql,
  (count(*) filter (where w.status = 'not_qualified'))::int as "notQualified"`;

const DAY = 864e5;
const ZERO: Counts = { leads: 0, new: 0, mql: 0, sql: 0, notQualified: 0 };
const shiftDay = (day: string, by: number) =>
  new Date(Date.parse(day) + by * DAY).toISOString().slice(0, 10);

export async function getBreakdown(
  session: ResolvedSession,
  projectId: string,
  range: ReportSpan,
  now: Date = new Date(),
  filter: ReportFilter = {},
): Promise<ReportsBreakdown> {
  assertCan(session, 'report.read', projectId);
  const ctes = reportWindow(projectId, now, range, filter);
  const { first, last } = windowDays(range, filter);

  return withTenant(session, async (tx) => {
    // One round trip: the window bounds and both groups. A missing project has no `b` row. An empty window still has
    // `b`, and then both groups are null. The order lives in the aggregates, so it does not depend on the planner.
    const [row] = (
      await tx.execute<BreakdownAggRow>(sql`
        with ${ctes},
        source_rows as (
          select w.source, ${COUNTS}
          from w
          group by w.source
        ),
        campaign_rows as (
          select nullif(btrim(w.campaign), '') as campaign, ${COUNTS}
          from w
          group by 1
        )
        select to_char(${first}, 'YYYY-MM-DD') as from_day,
               to_char(${last}, 'YYYY-MM-DD') as today,
               (select json_agg(s order by s.leads desc, s.source::text asc) from source_rows s) as sources,
               -- ties by code point so the order does not depend on the database locale
               (select json_agg(c order by c.leads desc, (c.campaign collate "C") asc nulls last)
                  from campaign_rows c) as campaigns
        from b`)
    ).rows;
    if (!row) throw new AppError('NOT_FOUND');

    const nDays = Math.round((Date.parse(bound.today) - Date.parse(bound.from_day)) / DAY) + 1;
    const prevTo = shiftDay(bound.from_day, -1);
    const prevFrom = shiftDay(prevTo, -(nDays - 1));

    const [totals] = (await tx.execute<Counts>(sql`with ${ctes} select ${COUNTS} from w`)).rows;
    const [previous] = (
      await tx.execute<Counts>(sql`
        with ${reportWindow(projectId, now, range, { ...filter, from: prevFrom, to: prevTo })}
        select ${COUNTS} from w`)
    ).rows;
    const perDay = (
      await tx.execute<{ date: string; count: number }>(sql`
        with ${ctes},
        days as (select d::date as day from b, generate_series(${first}, ${last}, interval '1 day') d)
        select to_char(days.day, 'YYYY-MM-DD') as date, count(w.id)::int as count
        from days left join w on w.day = days.day
        group by days.day order by days.day`)
    ).rows;
    const hours = (
      await tx.execute<{ hour: number; count: number }>(sql`
        with ${ctes}, bz as (select tz from b)
        select extract(hour from (w.created_at at time zone bz.tz))::int as hour, count(*)::int as count
        from w, bz group by 1`)
    ).rows;
    const byHour = Array.from(
      { length: 24 },
      (_, h) => hours.find((r) => r.hour === h)?.count ?? 0,
    );
    // The campaign list ignores the campaign, source and status filters, so choosing one never empties the list.
    const options = (
      await tx.execute<{ campaign: string }>(sql`
        with ${reportWindow(projectId, now, range, { from: filter.from, to: filter.to })}
        select campaign from (
          select distinct nullif(btrim(w.campaign), '') as campaign from w
        ) c
        where campaign is not null
        order by campaign collate "C"
        limit 100`)
    ).rows;

    return projectBreakdown({
      range,
      totals: totals ?? ZERO,
      previous: previous ?? ZERO,
      perDay,
      byHour,
      campaigns: options.map((c) => c.campaign),
      custom: filter.from !== undefined,
      from: row.from_day,
      to: row.today,
      bySource: row.sources ?? [],
      byCampaign: row.campaigns ?? [],
    });
  });
}
