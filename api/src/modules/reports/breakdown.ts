import { sql } from 'drizzle-orm';
import type { LeadStatus } from '../../contracts/common.ts';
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
/** What every dimension row carries on top of the counts (R14). */
type Extra = { medianReplyMin: number | null };
type SourceAgg = { key: ReportsBreakdown['bySource'][number]['source'] } & Counts & Extra;
type CampaignAgg = { key: string | null } & Counts & Extra;
type StatusAgg = { key: LeadStatus } & Counts & Extra;
type OwnerAgg = { key: string | null; name: string | null } & Counts & Extra;
type KeyedLeads = { k: string | null; leads: number };
type BreakdownAggRow = {
  from_day: string;
  today: string;
  sources: SourceAgg[] | null;
  campaigns: CampaignAgg[] | null;
  statuses: StatusAgg[] | null;
  owners: OwnerAgg[] | null;
  weekdays: { dow: number; count: number }[] | null;
  response: {
    replied: number;
    median_s: number | null;
    p90_s: number | null;
    fast: number;
    quick: number;
    slow: number;
    late: number;
  };
};
type PreviousAggRow = {
  sources: KeyedLeads[] | null;
  campaigns: KeyedLeads[] | null;
  statuses: KeyedLeads[] | null;
  owners: KeyedLeads[] | null;
};

const COUNTS = sql`
  count(*)::int as leads,
  (count(*) filter (where w.status = 'new'))::int as new,
  (count(*) filter (where w.status = 'mql'))::int as mql,
  (count(*) filter (where w.status = 'sql'))::int as sql,
  (count(*) filter (where w.status = 'not_qualified'))::int as "notQualified"`;
// Median first reply per row, whole minutes (the Overview rounds the same way). Rows with no answered lead are null.
const MEDIAN = sql`(round(percentile_cont(0.5) within group (order by w.reply_s) / 60))::int as "medianReplyMin"`;

// First reply, worked out like the Overview (overview.ts): for each lead its first inbound WhatsApp message on or after
// the lead was created (and before the contact's next lead), then the first outbound message after it. A lead without both
// has no reply time and is left out of the medians. `lr` is the window's leads with that time in seconds (`reply_s`).
const replyCtes = (projectId: string) => sql`
  contact_leads as (
    select l.id, lead(l.created_at) over (partition by l.contact_id order by l.created_at, l.id) as next_at
    from leads l
    where l.project_id = ${projectId} and not l.is_test
      and l.contact_id in (select distinct contact_id from w)
  ),
  firsts as (
    select w.id as lead_id, w.contact_id, (
      select min(m.ts) from wa_messages m join wa_conversations c on c.id = m.conversation_id
      where c.project_id = ${projectId} and c.contact_id = w.contact_id and m.direction = 'in'
        and m.ts >= w.created_at and (cl.next_at is null or m.ts < cl.next_at)
    ) as first_in
    from w join contact_leads cl on cl.id = w.id
  ),
  replies as (
    select f.lead_id, extract(epoch from (
      select min(m.ts) from wa_messages m join wa_conversations c on c.id = m.conversation_id
      where c.project_id = ${projectId} and c.contact_id = f.contact_id and m.direction = 'out' and m.ts > f.first_in
    ) - f.first_in) as reply_s
    from firsts f where f.first_in is not null
  ),
  lr as (
    select w.id, w.status, w.source, w.campaign, w.owner_id, w.day, r.reply_s
    from w left join replies r on r.lead_id = w.id
  )`;

const DAY = 864e5;
const ZERO: Counts = { leads: 0, new: 0, mql: 0, sql: 0, notQualified: 0 };
const STATUS_ORDER: LeadStatus[] = ['new', 'mql', 'sql', 'not_qualified'];
const shiftDay = (day: string, by: number) =>
  new Date(Date.parse(day) + by * DAY).toISOString().slice(0, 10);
const asMinutes = (seconds: number | null | undefined) =>
  seconds == null ? null : Math.round(Number(seconds) / 60);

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
    // One round trip: the window bounds, the four dimensions, the weekdays and the first-reply figures. A missing project
    // has no `b` row. An empty window still has `b`, and then every group is null. The order lives in the aggregates, so
    // it does not depend on the planner.
    const [row] = (
      await tx.execute<BreakdownAggRow>(sql`
        with ${ctes},
        ${replyCtes(projectId)},
        source_rows as (
          select w.source as key, ${COUNTS}, ${MEDIAN} from lr w group by 1
        ),
        campaign_rows as (
          select nullif(btrim(w.campaign), '') as key, ${COUNTS}, ${MEDIAN} from lr w group by 1
        ),
        status_rows as (
          select w.status as key, ${COUNTS}, ${MEDIAN} from lr w group by 1
        ),
        owner_rows as (
          select w.owner_id::text as key, max(u.name) as name, ${COUNTS}, ${MEDIAN}
          from lr w left join users u on u.id = w.owner_id group by 1
        ),
        weekday_rows as (
          select extract(isodow from w.day)::int as dow, count(*)::int as count from lr w group by 1
        )
        select to_char(${first}, 'YYYY-MM-DD') as from_day,
               to_char(${last}, 'YYYY-MM-DD') as today,
               (select json_agg(s order by s.leads desc, s.key::text asc) from source_rows s) as sources,
               -- ties by code point so the order does not depend on the database locale
               (select json_agg(c order by c.leads desc, (c.key collate "C") asc nulls last)
                  from campaign_rows c) as campaigns,
               (select json_agg(t) from status_rows t) as statuses,
               (select json_agg(o order by o.leads desc, (o.name collate "C") asc nulls last, o.key asc nulls last)
                  from owner_rows o) as owners,
               (select json_agg(d) from weekday_rows d) as weekdays,
               (select json_build_object(
                  'replied', (count(*) filter (where w.reply_s is not null))::int,
                  'median_s', percentile_cont(0.5) within group (order by w.reply_s),
                  'p90_s', percentile_cont(0.9) within group (order by w.reply_s),
                  'fast', (count(*) filter (where w.reply_s < 300))::int,
                  'quick', (count(*) filter (where w.reply_s >= 300 and w.reply_s < 1800))::int,
                  'slow', (count(*) filter (where w.reply_s >= 1800 and w.reply_s < 7200))::int,
                  'late', (count(*) filter (where w.reply_s >= 7200))::int
                ) from lr w) as response
        from b`)
    ).rows;
    if (!row) throw new AppError('NOT_FOUND');

    const nDays = Math.round((Date.parse(row.today) - Date.parse(row.from_day)) / DAY) + 1;
    const prevTo = shiftDay(row.from_day, -1);
    const prevFrom = shiftDay(prevTo, -(nDays - 1));
    const prevCtes = reportWindow(projectId, now, range, { ...filter, from: prevFrom, to: prevTo });

    const [totals] = (await tx.execute<Counts>(sql`with ${ctes} select ${COUNTS} from w`)).rows;
    const [previous] = (await tx.execute<Counts>(sql`with ${prevCtes} select ${COUNTS} from w`))
      .rows;
    // The same dimensions in the period just before, leads only, for the "Change" column.
    const [before] = (
      await tx.execute<PreviousAggRow>(sql`
        with ${prevCtes},
        s as (select w.source::text as k, count(*)::int as leads from w group by 1),
        c as (select nullif(btrim(w.campaign), '') as k, count(*)::int as leads from w group by 1),
        t as (select w.status::text as k, count(*)::int as leads from w group by 1),
        o as (select w.owner_id::text as k, count(*)::int as leads from w group by 1)
        select (select json_agg(s) from s) as sources, (select json_agg(c) from c) as campaigns,
               (select json_agg(t) from t) as statuses, (select json_agg(o) from o) as owners
        from b`)
    ).rows;
    const previousPerDay = (
      await tx.execute<{ count: number }>(sql`
        with ${prevCtes},
        days as (select d::date as day from b, generate_series(${prevFrom}::date, ${prevTo}::date, interval '1 day') d)
        select count(w.id)::int as count
        from days left join w on w.day = days.day
        group by days.day order by days.day`)
    ).rows.map((r) => r.count);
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

    const keyed = (rows: KeyedLeads[] | null | undefined) =>
      new Map((rows ?? []).map((r) => [r.k, r.leads]));
    const respRaw = row.response;
    const weekdayCounts = Array.from(
      { length: 7 },
      (_, d) => row.weekdays?.find((r) => r.dow === d + 1)?.count ?? 0,
    );

    return projectBreakdown(
      {
        range,
        totals: totals ?? ZERO,
        previous: previous ?? ZERO,
        previousPerDay,
        perDay,
        byHour,
        byWeekday: weekdayCounts,
        response: {
          medianMin: asMinutes(respRaw.median_s),
          p90Min: asMinutes(respRaw.p90_s),
          replied: respRaw.replied,
          buckets: {
            fast: respRaw.fast,
            quick: respRaw.quick,
            slow: respRaw.slow,
            late: respRaw.late,
          },
        },
        campaigns: options.map((c) => c.campaign),
        custom: filter.from !== undefined,
        from: row.from_day,
        to: row.today,
        bySource: row.sources ?? [],
        byCampaign: row.campaigns ?? [],
        byStatus: [...(row.statuses ?? [])].sort(
          (a, b) => STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key),
        ),
        byOwner: row.owners ?? [],
        before: {
          sources: keyed(before?.sources),
          campaigns: keyed(before?.campaigns),
          statuses: keyed(before?.statuses),
          owners: keyed(before?.owners),
        },
      },
      session,
    );
  });
}
