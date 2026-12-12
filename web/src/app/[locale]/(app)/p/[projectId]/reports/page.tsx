import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { LeadFilters } from '../../../../../../components/filters/lead-filters.tsx';
import type { RangeTab } from '../../../../../../components/reports/range-tabs.tsx';
import { ReportsScreen } from '../../../../../../components/reports/reports-screen.tsx';
import { reportsQuery } from '../../../../../../contracts/reports.ts';
import { getProject } from '../../../../../../lib/data/projects.ts';
import { getBreakdown } from '../../../../../../lib/data/reports.ts';
import { createFormat } from '../../../../../../lib/i18n/format.ts';
import type { Locale } from '../../../../../../lib/i18n/routing.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';

const RANGE_DAYS = { '7': 7, '30': 30, '90': 90 } as const;

// Reports (F13b). The range lives in the address. A missing or unknown value is 30, so a bad link
// still opens the page. Numbers are in the client's own time zone.
export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('reports', projectId);
  const query = await searchParams;
  const asked = query.range;
  const raw = Array.isArray(asked) ? asked[0] : asked;
  const range: RangeTab = raw === '7' || raw === '90' ? raw : '30';
  const one = (key: string) => {
    const v = (query as Record<string, string | string[] | undefined>)[key];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  // A date range needs both ends: while only one is chosen the dates are ignored, the source still applies.
  const both = Boolean(one('from') && one('to'));
  const filter = reportsQuery.safeParse({
    projectId,
    from: both ? one('from') : undefined,
    to: both ? one('to') : undefined,
    source: one('source'),
  });
  const narrow = filter.success
    ? { from: filter.data.from, to: filter.data.to, source: filter.data.source }
    : {};
  const [data, project] = await Promise.all([
    getBreakdown(projectId, RANGE_DAYS[range], narrow),
    getProject(projectId),
  ]);
  if (!project) notFound();
  const format = createFormat({ locale: locale as Locale, timeZone: project.timezone });
  return (
    <ReportsScreen
      data={data}
      range={range}
      format={format}
      filters={<LeadFilters withStatus={false} />}
    />
  );
}
