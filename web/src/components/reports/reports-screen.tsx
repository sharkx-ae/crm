import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { NO_CAMPAIGN } from '../../contracts/reports.ts';
import type { Formatter } from '../../lib/i18n/format.ts';
import { campaignText } from '../../lib/reports/campaign.ts';
import { buildDimensions } from '../../lib/reports/dimension-rows.ts';
import { type PeriodChange, periodChange } from '../../lib/reports/dimensions.ts';
import { Card } from '../ui/card.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Kpi, KpiStrip } from '../ui/kpi.tsx';
import { ChangeText } from './change-text.tsx';
import { type Dimension, DimensionTable } from './dimension-table.tsx';
import { ExportMenu } from './export-menu.tsx';
import { PrintHeader } from './print-header.tsx';
import { foldSources, RankedBars } from './ranked-bars.tsx';
import { HourBars, ResponseTime, StatusFunnel, WeekdayBars } from './report-charts.tsx';
import { TrendChart } from './trend-chart.tsx';

// Reports (F13b, revised in R14): a detailed report for the chosen window and filters. From the top: the KPI strip (each
// tile with its change against the period before), leads per day with the period before as a dashed line, the status
// funnel, when leads arrive (hour and weekday), response time, leads by platform, then one dimension table (Source,
// Campaign, Owner for staff, Status). Everything is aggregate; the api decides what each role may see, and this screen
// only draws what it is given. The same page prints: see reports-print.css.

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export async function ReportsScreen({
  data,
  projectId,
  format,
  filters,
  client,
  timeZone,
  filter = {},
  csvQuery,
  fileName,
}: {
  data: ReportsBreakdown;
  projectId: string;
  format: Formatter;
  /** The filter line (a client component). */
  filters: ReactNode;
  /** The client's name, for the printed header. */
  client: string;
  timeZone: string;
  /** The filters in force, for the printed header. */
  filter?: { source?: string; status?: string; campaign?: string };
  /** The address query of the CSV route for this view. */
  csvQuery: string;
  /** The saved PDF's name without the extension. */
  fileName: string;
}) {
  const t = await getTranslations('reports.breakdown');
  const tFilters = await getTranslations('reports.filters');
  const tStatus = await getTranslations('common.status');
  const tSource = await getTranslations('common.source');
  const tDuration = await getTranslations('common.duration');
  const tOverview = await getTranslations('reports.overview');
  const { totals, previous } = data;
  const days = data.perDay.length;
  const none = format.number(null);
  const rate = (r: number | null) => (r === null ? none : format.percent(r));
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const minutes = (m: number | null) =>
    m === null
      ? none
      : m < 1
        ? tOverview('underMinute')
        : format.duration(m, (k, v) => tDuration(k as 'min' | 'h' | 'hMin', v));

  const sentence = (c: PeriodChange) =>
    c.kind === 'none'
      ? t('vsPrevious.none')
      : c.kind === 'same'
        ? t('vsPrevious.same', { days })
        : t('vsPrevious.change', { pct: format.percent(c.ratio), days });
  const caption = (current: number | null, before: number | null) => {
    const c =
      current === null || before === null ? periodChange(0, 0) : periodChange(current, before);
    return (
      <ChangeText
        change={c}
        text={sentence(c)}
        upLabel={t('vsPrevious.up')}
        downLabel={t('vsPrevious.down')}
        className="text-label text-role-ink-muted"
      />
    );
  };
  // A rate before: its own leads in the period before. No leads then means no rate, so no comparison.
  const prevRate = (count: number) => (previous.leads > 0 ? count / previous.leads : null);

  const campaignName = (value: string | null) =>
    campaignText(value, {
      none: t('noCampaign'),
      unnamed: (tail) => t('campaign.unnamed', { tail }),
      idTitle: (id) => t('campaign.idTitle', { id }),
    }).label;

  const dimensions: Dimension[] = buildDimensions(data, projectId, {
    source: (s) => tSource(s as 'meta'),
    status: (s) => tStatus(s as 'new'),
    noCampaign: t('noCampaign'),
    unnamedCampaign: (tail) => t('campaign.unnamed', { tail }),
    campaignIdTitle: (id) => t('campaign.idTitle', { id }),
    unassigned: t('dim.unassigned'),
  }).map((d) => ({
    key: d.key,
    title: t(`dim.${d.key}`),
    tableLabel: t(
      d.key === 'source'
        ? 'sourceTable'
        : d.key === 'campaign'
          ? 'campaignTable'
          : d.key === 'owner'
            ? 'ownerTable'
            : 'statusTable',
    ),
    rows: d.rows,
  }));

  const hasPrevious = previous.leads > 0;
  const points = data.perDay.map((d, i) => {
    const day = format.plainDay(d.date);
    return {
      key: d.date,
      label: day,
      count: d.count,
      title: t('perDay.bar', { day, n: d.count }),
      previous: hasPrevious ? (data.previousPerDay[i] ?? 0) : null,
    };
  });
  const peakDayIndex = points.reduce(
    (best, p, i) => (p.count > (points[best]?.count ?? 0) ? i : best),
    0,
  );
  const peakPoint = points[peakDayIndex];
  const best = peakPoint && peakPoint.count > 0 ? peakPoint : null;

  const sources = foldSources(data.bySource.map((s) => ({ source: s.source, count: s.leads })));
  const numberFormat = {
    number: (n: number) => format.number(n),
    percent: (r: number) => format.percent(r),
  };
  const filterWords: string[] = [];
  if (filter.source) filterWords.push(`${tFilters('source')}: ${tSource(filter.source as 'meta')}`);
  if (filter.status) filterWords.push(`${tFilters('status')}: ${tStatus(filter.status as 'new')}`);
  if (filter.campaign) {
    filterWords.push(
      `${tFilters('campaign')}: ${filter.campaign === NO_CAMPAIGN ? t('noCampaign') : campaignName(filter.campaign)}`,
    );
  }
  const range = t('caption', { from: format.plainDay(data.from), to: format.plainDay(data.to) });

  return (
    <div data-report className="flex flex-col gap-4 rail:gap-6">
      <PrintHeader
        client={client}
        from={format.plainDay(data.from)}
        to={format.plainDay(data.to)}
        filters={filterWords}
        created={format.date(new Date().toISOString())}
      />
      {filters}
      {/* On a phone and a tablet the range and Export stay in view while the page scrolls. */}
      <section
        data-report-bar
        aria-label={t('stickyLabel')}
        className="sticky top-0 z-20 -mx-3 flex items-center justify-between gap-3 border-role-line border-b bg-role-page px-3 py-2 rail:-mx-6 rail:px-6 wide:static wide:mx-0 wide:border-0 wide:p-0"
      >
        <p className="m-0 min-w-0 text-label text-role-ink-muted">{range}</p>
        <ExportMenu csvQuery={csvQuery} fileName={fileName} />
      </section>
      {totals.leads === 0 ? (
        <EmptyState title={data.custom ? t('emptyCustom') : t('empty', { n: data.range })} />
      ) : (
        <>
          <KpiStrip grid>
            <Kpi
              label={t('col.leads')}
              value={format.number(totals.leads)}
              trend={caption(totals.leads, previous.leads)}
            />
            <Kpi
              label={t('col.mql')}
              value={format.number(totals.mql)}
              trend={caption(totals.mql, previous.mql)}
            />
            <Kpi
              label={t('col.sql')}
              value={format.number(totals.sql)}
              trend={caption(totals.sql, previous.sql)}
            />
            <Kpi
              label={t('col.notQualified')}
              value={format.number(totals.notQualified)}
              trend={caption(totals.notQualified, previous.notQualified)}
            />
            <Kpi
              label={t('col.mqlRate')}
              value={rate(totals.mqlRate)}
              trend={caption(totals.mqlRate, prevRate(previous.mql))}
            />
            <Kpi
              label={t('col.sqlRate')}
              value={rate(totals.sqlRate)}
              trend={caption(totals.sqlRate, prevRate(previous.sql))}
            />
          </KpiStrip>

          <div
            data-report-grid
            className="grid grid-cols-1 gap-4 rail:gap-6 wide:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
          >
            <Card className="min-w-0">
              <PanelHead
                title={t('perDay.title')}
                caption={best ? t('perDay.peak', { n: best.count, day: best.label }) : ''}
              />
              <TrendChart
                points={points}
                label={t('perDay.label', { zone: format.zoneLabel() })}
                bestLabel={t('perDay.best', { n: best?.count ?? 0 })}
                hint={t('perDay.hint')}
                legend={{
                  current: t('perDay.current'),
                  previous: hasPrevious ? t('perDay.previous', { days }) : null,
                }}
                tableHeads={{
                  day: t('perDay.tableDay'),
                  value: t('perDay.tableLeads'),
                  previous: t('perDay.previous', { days }),
                }}
              />
            </Card>
            <Card className="min-w-0">
              <PanelHead title={t('funnel.title')} caption={t('funnel.caption')} />
              <StatusFunnel
                label={t('funnel.label')}
                total={totals.leads}
                format={numberFormat}
                tableHeads={{
                  status: t('funnel.tableStatus'),
                  count: t('col.leads'),
                  share: t('funnel.tableShare'),
                }}
                parts={[
                  {
                    key: 'new',
                    label: tStatus('new'),
                    count: totals.new,
                    dot: 'bg-role-ink-faint',
                  },
                  { key: 'mql', label: tStatus('mql'), count: totals.mql, dot: 'bg-yan-blue' },
                  { key: 'sql', label: tStatus('sql'), count: totals.sql, dot: 'bg-yan-violet' },
                  {
                    key: 'nq',
                    label: tStatus('not_qualified'),
                    count: totals.notQualified,
                    dot: 'bg-role-danger',
                  },
                ]}
              />
            </Card>
          </div>

          <div
            data-report-grid
            className="grid grid-cols-1 gap-4 rail:gap-6 wide:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
          >
            <Card className="min-w-0">
              <PanelHead
                title={t('hours.title')}
                caption={t('hours.caption', { zone: format.zoneLabel() })}
              />
              <HourBars
                counts={data.byHour}
                label={t('hours.label')}
                hourLabel={hour}
                tableHeads={{ hour: t('hours.tableHour'), value: t('perDay.tableLeads') }}
                caption={t('hours.hint')}
              />
            </Card>
            <Card className="min-w-0">
              <PanelHead
                title={t('weekday.title')}
                caption={t('weekday.caption', { zone: format.zoneLabel() })}
              />
              <WeekdayBars
                counts={data.byWeekday}
                label={t('weekday.label')}
                dayLabel={(i) => t(`weekday.days.${WEEKDAYS[i] ?? 'mon'}`)}
                tableHeads={{ day: t('weekday.tableDay'), value: t('perDay.tableLeads') }}
                caption={t('weekday.hint')}
              />
            </Card>
          </div>

          <div data-report-grid className="grid grid-cols-1 gap-4 rail:grid-cols-2 rail:gap-6">
            <Card className="min-w-0">
              <PanelHead
                title={t('response.title')}
                caption={t('caption', {
                  from: format.plainDay(data.from),
                  to: format.plainDay(data.to),
                })}
              />
              <ResponseTime
                figures={[
                  {
                    key: 'median',
                    label: t('response.median'),
                    value: minutes(data.response.medianMin),
                  },
                  { key: 'p90', label: t('response.p90'), value: minutes(data.response.p90Min) },
                ]}
                buckets={(['fast', 'quick', 'slow', 'late'] as const).map((k) => ({
                  key: k,
                  label: t(`response.bucket.${k}`),
                  count: data.response.buckets[k],
                }))}
                format={numberFormat}
                label={t('response.label')}
                tableHead={t('response.tableBucket')}
                valueHead={t('perDay.tableLeads')}
                caption={t('response.caption', { n: data.response.replied })}
              />
            </Card>
            <Card className="min-w-0">
              <PanelHead title={t('platformTitle')} caption={t('bySourceCaption')} />
              <RankedBars
                rows={sources}
                format={(n) => format.number(n)}
                hrefFor={(r) =>
                  r.kind === 'source' ? `/p/${projectId}/leads?source=${r.source}` : null
                }
                labelOf={(r) =>
                  r.kind === 'source' ? tSource(r.source) : t('otherSources', { n: r.sources })
                }
              />
            </Card>
          </div>

          <DimensionTable
            dimensions={dimensions}
            total={totals.leads}
            days={days}
            timeZone={timeZone}
          />
        </>
      )}
    </div>
  );
}

function PanelHead({ title, caption }: { title: string; caption: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h2 className="m-0 font-heading text-section">{title}</h2>
      <span className="text-label text-role-ink-muted">{caption}</span>
    </div>
  );
}
