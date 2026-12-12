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

type BoundRow = { from_day: string; today: string };
type Counts = { leads: number; new: number; mql: number; sql: number; notQualified: number };
type SourceAgg = { source: ReportsBreakdown['bySource'][number]['source'] } & Counts;
type CampaignAgg = { campaign: string | null } & Counts;

const COUNTS = sql`
  count(*)::int as leads,
  (count(*) filter (where w.status = 'new'))::int as new,
  (count(*) filter (where w.status = 'mql'))::int as mql,
  (count(*) filter (where w.status = 'sql'))::int as sql,
  (count(*) filter (where w.status = 'not_qualified'))::int as "notQualified"`;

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
    // A missing project has no `b` row. An empty window still has `b`, and then both groups are [].
    const bounds = (
      await tx.execute<BoundRow>(sql`
        with ${ctes}
        select to_char(${first}, 'YYYY-MM-DD') as from_day,
               to_char(${last}, 'YYYY-MM-DD') as today
        from b`)
    ).rows;
    const bound = bounds[0];
    if (!bound) throw new AppError('NOT_FOUND');

    const sources = (
      await tx.execute<SourceAgg>(sql`
        with ${ctes}
        select w.source, ${COUNTS}
        from w
        group by w.source
        order by count(*) desc, w.source::text asc`)
    ).rows;

    const campaigns = (
      await tx.execute<CampaignAgg>(sql`
        with ${ctes}
        select nullif(btrim(w.campaign), '') as campaign, ${COUNTS}
        from w
        group by 1
        -- ties by code point so the order does not depend on the database locale
        order by count(*) desc, (nullif(btrim(w.campaign), '') collate "C") asc nulls last`)
    ).rows;

    return projectBreakdown({
      range,
      custom: filter.from !== undefined,
      from: bound.from_day,
      to: bound.today,
      bySource: sources,
      byCampaign: campaigns,
    });
  });
}
