import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Source } from '../../contracts/common.ts';
import type { OverviewResponse } from '../../contracts/reports.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withTenant } from '../../lib/tenant/index.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';
import { assertCan } from '../leads/access.ts';
import { leadContactJoin, leadOwnerJoin, leadRowColumns } from '../leads/projection.ts';
import { leads } from '../leads/schema.ts';
import { projectOverview } from './projection.ts';
import { reportWindow } from './window.ts';

// GET /reports/overview (F13a S1–S3). Read-only aggregates in one withTenant transaction, never cached.
// - Window: the last 30 calendar days in the client's own time zone, today included. The bounds are computed once and
//   the column is compared with them (so leads_project_created_idx serves it); `at time zone` per day handles DST.
//   Leads (30 d) is the sum of the 30 buckets, and the rates and the median use the same leads.
// - Test leads never count, for any role (an explicit `not is_test` in every statement).
// - First reply (plan D1–D3) is computed from wa_messages, the source of truth: for each lead, its first inbound
//   message on or after the lead was created (and before the contact's next lead), then the first outbound message
//   (any origin) strictly after it. Leads without both are left out. True median, rounded to whole minutes.

/** The waiting-for-review list on the client's Overview (the tile shows the full count). */
export const WAITING_LIST_SIZE = 5;

type DayRow = { date: string; count: number; qualified: number; sql_count: number };
type SourceRow = { source: Source; count: number };
type OverviewAggRow = {
  days: DayRow[] | null;
  sources: SourceRow[] | null;
  median_s: number | null;
};

export async function getOverview(
  session: ResolvedSession,
  projectId: string,
  now: Date = new Date(),
): Promise<OverviewResponse> {
  assertCan(session, 'report.read', projectId);
  const ctes = reportWindow(projectId, now, 30);

  return withTenant(session, async (tx) => {
    const [agg] = (
      await tx.execute<OverviewAggRow>(sql`
        with ${ctes},
        days as (
          select d::date as day from b, generate_series(b.today - 29, b.today, interval '1 day') d
        ),
        day_rows as (
          select to_char(days.day, 'YYYY-MM-DD') as date,
            count(w.id)::int as count,
            (count(w.id) filter (where w.status in ('mql', 'sql')))::int as qualified,
            (count(w.id) filter (where w.status = 'sql'))::int as sql_count
          from days left join w on w.day = days.day
          group by days.day
          order by days.day
        ),
        source_rows as (
          select w.source, count(*)::int as count from w
          group by w.source
          order by count(*) desc, w.source::text asc
        ),
        contact_leads as (
          select l.id, lead(l.created_at) over (partition by l.contact_id order by l.created_at, l.id) as next_at
          from leads l
          where l.project_id = ${projectId} and not l.is_test
            and l.contact_id in (select distinct contact_id from w)
        ),
        firsts as (
          select w.contact_id, (
            select min(m.ts) from wa_messages m join wa_conversations c on c.id = m.conversation_id
            where c.project_id = ${projectId} and c.contact_id = w.contact_id and m.direction = 'in'
              and m.ts >= w.created_at and (cl.next_at is null or m.ts < cl.next_at)
          ) as first_in
          from w join contact_leads cl on cl.id = w.id
        ),
        replies as (
          select f.first_in, (
            select min(m.ts) from wa_messages m join wa_conversations c on c.id = m.conversation_id
            where c.project_id = ${projectId} and c.contact_id = f.contact_id and m.direction = 'out'
              and m.ts > f.first_in
          ) as first_out
          from firsts f where f.first_in is not null
        )
        select
          (select json_agg(day_rows order by day_rows.date) from day_rows) as days,
          (select json_agg(source_rows order by source_rows.count desc, source_rows.source::text asc) from source_rows) as sources,
          (select percentile_cont(0.5) within group (
            order by extract(epoch from first_out - first_in)
          ) from replies where first_out is not null) as median_s`)
    ).rows;

    const days = agg?.days ?? [];
    // RLS hid the project, or it does not exist (assertCan already turned a foreign client into 404).
    if (days.length === 0) throw new AppError('NOT_FOUND');
    const sources = agg?.sources ?? [];

    const leads30 = sum(days, (d) => d.count);
    const qualified = sum(days, (d) => d.qualified);
    const sqlCount = sum(days, (d) => d.sql_count);
    const medianS = agg?.median_s == null ? null : Number(agg.median_s);
    const waiting =
      session.role === 'client' ? await waitingLeads(tx, projectId) : { count: 0, rows: [] };

    return projectOverview(session, {
      kpis: {
        leads30,
        newToday: days.at(-1)?.count ?? 0,
        medianFirstReplyMin: medianS === null ? null : Math.round(medianS / 60),
        mqlRate: leads30 ? qualified / leads30 : null,
        sqlRate: leads30 ? sqlCount / leads30 : null,
      },
      perDay: days.map((d) => ({ date: d.date, count: d.count })),
      bySource: sources.map((s) => ({ source: s.source, count: s.count })),
      waitingCount: waiting.count,
      waiting: waiting.rows,
    });
  });
}

/** Unreviewed real leads, all time (the same number as the Leads screen's tab), and the newest few. */
async function waitingLeads(tx: Tx, projectId: string) {
  const where = and(
    eq(leads.projectId, projectId),
    eq(leads.isTest, false),
    eq(leads.status, 'new'),
  );
  const [total] = await tx.select({ n: count() }).from(leads).where(where);
  const rows = await tx
    .select(leadRowColumns)
    .from(leads)
    .innerJoin(contacts, leadContactJoin)
    .leftJoin(users, leadOwnerJoin)
    .where(where)
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(WAITING_LIST_SIZE);
  return { count: total?.n ?? 0, rows };
}

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);
