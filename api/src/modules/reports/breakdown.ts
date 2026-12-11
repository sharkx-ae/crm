import { sql } from 'drizzle-orm';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { assertCan } from '../leads/access.ts';
import { projectBreakdown } from './projection.ts';
import { type ReportSpan, reportWindow } from './window.ts';

// GET /reports/breakdown (F13b). Same window as the Overview, for 7, 30 or 90 local days.
// Read-only, one withTenant transaction, never cached. Test leads are excluded for every role.

type BoundRow = { from_day: string; today: string };
type SourceAgg = {
  source: ReportsBreakdown['bySource'][number]['source'];
  leads: number;
  mql: number;
  sql: number;
};
type CampaignAgg = { campaign: string | null; leads: number; mql: number; sql: number };

export async function getBreakdown(
  session: ResolvedSession,
  projectId: string,
  range: ReportSpan,
  now: Date = new Date(),
): Promise<ReportsBreakdown> {
  assertCan(session, 'report.read', projectId);
  const ctes = reportWindow(projectId, now, range);
  const offset = range - 1;

  return withTenant(session, async (tx) => {
    // A missing project has no `b` row. An empty window still has `b`, and then both groups are [].
    const bounds = (
      await tx.execute<BoundRow>(sql`
        with ${ctes}
        select to_char(b.today - ${sql.raw(String(offset))}, 'YYYY-MM-DD') as from_day,
               to_char(b.today, 'YYYY-MM-DD') as today
        from b`)
    ).rows;
    const bound = bounds[0];
    if (!bound) throw new AppError('NOT_FOUND');

    const sources = (
      await tx.execute<SourceAgg>(sql`
        with ${ctes}
        select w.source,
          count(*)::int as leads,
          (count(*) filter (where w.status = 'mql'))::int as mql,
          (count(*) filter (where w.status = 'sql'))::int as sql
        from w
        group by w.source
        order by count(*) desc, w.source::text asc`)
    ).rows;

    const campaigns = (
      await tx.execute<CampaignAgg>(sql`
        with ${ctes}
        select nullif(btrim(w.campaign), '') as campaign,
          count(*)::int as leads,
          (count(*) filter (where w.status = 'mql'))::int as mql,
          (count(*) filter (where w.status = 'sql'))::int as sql
        from w
        group by 1
        -- ties by code point so the order does not depend on the database locale
        order by count(*) desc, (nullif(btrim(w.campaign), '') collate "C") asc nulls last`)
    ).rows;

    return projectBreakdown({
      range,
      from: bound.from_day,
      to: bound.today,
      bySource: sources,
      byCampaign: campaigns,
    });
  });
}
