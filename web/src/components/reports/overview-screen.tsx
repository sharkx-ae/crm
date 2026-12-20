import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { OverviewResponse } from '../../contracts/reports.ts';
import type { Formatter } from '../../lib/i18n/format.ts';
import { Card } from '../ui/card.tsx';
import { Chip } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Icon } from '../ui/icons.tsx';
import { Kpi, KpiStrip } from '../ui/kpi.tsx';
import { DayChart, peakIndex } from './day-chart.tsx';
import { NeedsAttention, RecentLeads } from './overview-panels.tsx';
import { foldSources, RankedBars } from './ranked-bars.tsx';
import { WaitingCard } from './waiting-card.tsx';

// Overview (F13a, revised by R13: compact one-row tiles, a slim Needs attention strip in the header row, and Recent leads
// at the bottom; the two main panels stay as they were). Mockup `viewOverview` minus the PRD hide list: no page title or sub-line, no deltas, no funnel,
// no Won, no cost per SQL). Staff: KPI strip, a "Leads per day" card and a quiet "Leads by source" aside. A client:
// one more tile, both panels quiet under a hairline, then the waiting-for-review card. No primary button.
// The two panels sit side by side from 1100px (the `wide` breakpoint); below it they stack, so the chart is never
// squeezed into a column narrower than its bars (at 900 to 1100px the rail is open and the content is ~800px).

const CHART_H = { staff: 264, client: 200 } as const;

export async function OverviewScreen({
  data,
  projectId,
  format,
}: {
  data: OverviewResponse;
  projectId: string;
  /** Bound to the user's locale and the client's time zone. */
  format: Formatter;
}) {
  const t = await getTranslations('reports.overview');
  const tDuration = await getTranslations('common.duration');
  const tSource = await getTranslations('common.source');
  const { kpis } = data;
  const client = data.view === 'client';
  const zone = format.zoneLabel();

  const none = (
    <span role="img" aria-label={t('noData')}>
      {format.number(null)}
    </span>
  );
  const median =
    kpis.medianFirstReplyMin === null
      ? none
      : kpis.medianFirstReplyMin === 0
        ? t('underMinute')
        : format.duration(kpis.medianFirstReplyMin, tDuration);
  const rate = (r: number | null) => (r === null ? none : format.percent(r));

  const points = data.perDay.map((d) => {
    const day = format.plainDay(d.date);
    return { key: d.date, label: day, count: d.count, title: t('perDay.bar', { day, n: d.count }) };
  });
  const total = points.reduce((sum, p) => sum + p.count, 0);
  const perDayAvg = points.length > 0 ? Math.round((total / points.length) * 10) / 10 : 0;
  const peak = peakIndex(points);
  const perDay = (
    <>
      <PanelHead
        title={t('perDay.title')}
        caption={
          peak >= 0
            ? t('perDay.peak', { n: points[peak]?.count ?? 0, day: points[peak]?.label ?? '' })
            : t('perDay.last30')
        }
        sub={t('perDay.summary', { total, perDay: format.number(perDayAvg) })}
      />
      <DayChart
        points={points}
        heightPx={client ? CHART_H.client : CHART_H.staff}
        fill={!client}
        label={t('perDay.label', { zone })}
        tableHeads={{ day: t('perDay.tableDay'), value: t('perDay.tableLeads') }}
        bestLabel={t('perDay.best', { n: points[peak]?.count ?? 0 })}
        hint={t('perDay.hint')}
        // A day with leads opens the Leads screen on that day (from = to, in the client's own calendar).
        hrefFor={(p) => (p.count > 0 ? `/p/${projectId}/leads?from=${p.key}&to=${p.key}` : null)}
      />
    </>
  );

  const rows = foldSources(data.bySource);
  const bySource = (
    <>
      <PanelHead title={t('bySource.title')} caption={t('bySource.caption')} />
      {rows.length === 0 ? (
        <EmptyState title={t('bySource.empty')} />
      ) : (
        <RankedBars
          rows={rows}
          format={(n) => format.number(n)}
          hrefFor={(r) => (r.kind === 'source' ? `/p/${projectId}/leads?source=${r.source}` : null)}
          labelOf={(r) =>
            r.kind === 'source' ? tSource(r.source) : t('bySource.other', { n: r.sources })
          }
        />
      )}
    </>
  );

  return (
    <div className="flex flex-1 flex-col gap-3 rail:gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-label text-role-ink-muted">
        {data.view === 'staff' ? (
          <NeedsAttention attention={data.attention} projectId={projectId} />
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3">
          <Chip tone="tag">{zone}</Chip>
          <span data-part="updated">
            {t('updated', { time: format.time(new Date().toISOString()) })}
          </span>
        </div>
      </div>

      <KpiStrip grid>
        <Kpi
          compact
          label={t('kpi.leads30')}
          value={format.number(kpis.leads30)}
          icon={<Icon name="users" size="sm" />}
        />
        <Kpi
          compact
          label={t('kpi.newToday')}
          value={format.number(kpis.newToday)}
          icon={<Icon name="userplus" size="sm" />}
        />
        <Kpi
          compact
          label={t('kpi.medianReply')}
          value={median}
          icon={<Icon name="clock" size="sm" />}
        />
        <Kpi
          compact
          label={t('kpi.mqlRate')}
          value={rate(kpis.mqlRate)}
          icon={<Icon name="target" size="sm" />}
        />
        <Kpi
          compact
          label={t('kpi.sqlRate')}
          value={rate(kpis.sqlRate)}
          icon={<Icon name="chart" size="sm" />}
        />
        {data.view === 'client' && (
          <Kpi
            compact
            label={t('kpi.waiting')}
            value={format.number(data.kpis.waiting)}
            hot={data.kpis.waiting > 0}
            icon={<Icon name="eye" size="sm" />}
          />
        )}
      </KpiStrip>

      {data.view === 'client' ? (
        <>
          <div className="grid flex-none grid-cols-1 gap-6 wide:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section className="min-w-0 border-t border-role-line pt-5">{perDay}</section>
            <section className="min-w-0 border-t border-role-line pt-5">{bySource}</section>
          </div>
          <WaitingCard rows={data.waiting} projectId={projectId} />
          <Card>
            <RecentLeads rows={data.recent} projectId={projectId} format={format} />
          </Card>
        </>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 wide:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col">{perDay}</Card>
          <section className="min-w-0 wide:pt-[25px]">{bySource}</section>
        </div>
      )}
      {data.view === 'staff' ? (
        <Card>
          <RecentLeads rows={data.recent} projectId={projectId} format={format} />
        </Card>
      ) : null}
    </div>
  );
}

function PanelHead({
  title,
  caption,
  sub,
}: {
  title: string;
  caption: ReactNode;
  /** One plain sentence under the title that says what the panel adds up to. */
  sub?: string;
}) {
  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className="m-0 whitespace-nowrap font-heading text-section">{title}</h2>
        <span className="text-label text-role-ink-muted">{caption}</span>
      </div>
      {sub ? <p className="m-0 mt-0.5 text-role-ink-muted">{sub}</p> : null}
    </div>
  );
}
