import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../../../components/i18n/scoped-messages.tsx';
import {
  type RangeTab,
  ReportFilters,
} from '../../../../../../components/reports/report-filters.tsx';
import { ReportsScreen } from '../../../../../../components/reports/reports-screen.tsx';
import { reportsQuery } from '../../../../../../contracts/reports.ts';
import { clientSlug } from '../../../../../../lib/csv.ts';
import { getProject } from '../../../../../../lib/data/projects.ts';
import { getBreakdown } from '../../../../../../lib/data/reports.ts';
import { createFormat } from '../../../../../../lib/i18n/format.ts';
import type { Locale } from '../../../../../../lib/i18n/routing.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';

const RANGE_DAYS = { '7': 7, '15': 15, '30': 30, '90': 90 } as const;

// Reports (F13b). Everything the person chose lives in the address: ?range=7|15|30|90|custom, from and to (custom),
// source, status, campaign. A missing or unknown value falls back (30 days, no filter), so a bad link still opens the
// page. Numbers are in the client's own time zone.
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
  const one = (key: string) => {
    const v = query[key];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  // A date range needs both ends: while only one is chosen the dates are ignored, the other filters still apply.
  const both = Boolean(one('from') && one('to'));
  const asked = one('range');
  const tab: RangeTab =
    both || asked === 'custom'
      ? 'custom'
      : asked === '7' || asked === '15' || asked === '90'
        ? asked
        : '30';
  const filter = reportsQuery.safeParse({
    projectId,
    from: both ? one('from') : undefined,
    to: both ? one('to') : undefined,
    source: one('source'),
    status: one('status'),
    campaign: one('campaign'),
  });
  const narrow = filter.success
    ? {
        from: filter.data.from,
        to: filter.data.to,
        source: filter.data.source,
        status: filter.data.status,
        campaign: filter.data.campaign,
      }
    : {};
  const [data, project] = await Promise.all([
    getBreakdown(projectId, tab === 'custom' ? 30 : RANGE_DAYS[tab], narrow),
    getProject(projectId),
  ]);
  if (!project) notFound();
  const format = createFormat({ locale: locale as Locale, timeZone: project.timezone });
  // The CSV route reads the same address filters; the saved PDF is named after the client and the dates shown.
  const csv = new URLSearchParams({
    projectId,
    range: String(tab === 'custom' ? 30 : RANGE_DAYS[tab]),
  });
  for (const [key, value] of Object.entries(narrow)) if (value) csv.set(key, value);
  return (
    <ScopedMessages modules={['reports', 'leads']}>
      <ReportsScreen
        data={data}
        projectId={projectId}
        format={format}
        client={project.name}
        timeZone={project.timezone}
        filter={{ source: narrow.source, status: narrow.status, campaign: narrow.campaign }}
        csvQuery={csv.toString()}
        fileName={`${clientSlug(project.name)}-report-${data.from}-${data.to}`}
        filters={<ReportFilters tab={tab} campaigns={data.campaigns} />}
      />
    </ScopedMessages>
  );
}
