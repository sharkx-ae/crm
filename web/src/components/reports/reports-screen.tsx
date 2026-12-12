import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import type { Formatter } from '../../lib/i18n/format.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { UserText } from '../ui/bidi.tsx';
import { Card } from '../ui/card.tsx';
import { ClickRow } from '../ui/click-row.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Kpi, KpiStrip } from '../ui/kpi.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { DayChart, peakIndex } from './day-chart.tsx';
import { foldSources, RankedBars } from './ranked-bars.tsx';
import { HourBars, StatusMix } from './report-charts.tsx';

// Reports (F13b): a detailed report for the chosen window and filters. From the top: the KPI strip, "What stands
// out" (plain sentences worked out from the numbers, with the change against the period before), leads per day,
// how the leads qualified, where they came from, when they arrive, then the source and campaign tables.
// Everything is aggregate: no owner, stage, notes or per-manager data, for any role.

type Quality = ReportsBreakdown['bySource'][number] extends infer R ? Omit<R, 'source'> : never;

/** A source needs this many leads before its SQL rate can be called the best (one lucky lead proves nothing). */
const MIN_LEADS_FOR_RATE = 5;

export async function ReportsScreen({
  data,
  projectId,
  format,
  filters,
}: {
  data: ReportsBreakdown;
  projectId: string;
  format: Formatter;
  /** The filter line (a client component). */
  filters: ReactNode;
}) {
  const t = await getTranslations('reports.breakdown');
  const tStatus = await getTranslations('common.status');
  const tSource = await getTranslations('common.source');
  const { totals, previous } = data;
  const days = data.perDay.length;
  const none = format.number(null);
  const rate = (r: number | null) => (r === null ? none : format.percent(r));
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;

  // What stands out: only sentences the numbers support.
  const notes: string[] = [];
  if (totals.leads > 0) {
    if (previous.leads === 0) {
      notes.push(t('note.noPrevious', { n: totals.leads, days }));
    } else {
      const change = (totals.leads - previous.leads) / previous.leads;
      const pct = format.percent(Math.abs(change));
      notes.push(
        change === 0
          ? t('note.same', { n: totals.leads, days })
          : t(change > 0 ? 'note.up' : 'note.down', {
              pct,
              days,
              from: previous.leads,
              to: totals.leads,
            }),
      );
    }
    const ranked = data.bySource.filter((s) => s.leads >= MIN_LEADS_FOR_RATE);
    const best = [...ranked].sort((a, b) => b.sqlRate - a.sqlRate || b.leads - a.leads)[0];
    if (best && best.sql > 0) {
      notes.push(
        t('note.bestSource', {
          source: tSource(best.source),
          rate: format.percent(best.sqlRate),
          n: best.leads,
        }),
      );
    }
    const top = data.bySource[0];
    if (top && data.bySource.length > 1) {
      notes.push(
        t('note.topSource', {
          source: tSource(top.source),
          share: format.percent(top.leads / totals.leads),
        }),
      );
    }
    const campaign = data.byCampaign.find((c) => c.campaign !== null);
    if (campaign?.campaign) {
      notes.push(t('note.topCampaign', { campaign: campaign.campaign, n: campaign.leads }));
    }
    const peak = data.byHour.indexOf(Math.max(...data.byHour));
    if (data.byHour[peak]) {
      notes.push(t('note.peakHour', { from: hour(peak), to: hour((peak + 1) % 24) }));
    }
    if (totals.new > 0) {
      notes.push(
        t('note.waiting', { n: totals.new, share: format.percent(totals.new / totals.leads) }),
      );
    }
  }

  const points = data.perDay.map((d) => {
    const day = format.plainDay(d.date);
    return { key: d.date, label: day, count: d.count, title: t('perDay.bar', { day, n: d.count }) };
  });
  const peakDay = peakIndex(points);
  const heads = {
    leads: t('col.leads'),
    new: t('col.new'),
    mql: t('col.mql'),
    sql: t('col.sql'),
    notQualified: t('col.notQualified'),
    mqlRate: t('col.mqlRate'),
    sqlRate: t('col.sqlRate'),
  };
  const rows = foldSources(data.bySource.map((s) => ({ source: s.source, count: s.leads })));

  return (
    <div className="flex flex-col gap-4 rail:gap-6">
      {filters}
      <p className="m-0 text-label text-role-ink-muted">
        {t('caption', { from: format.plainDay(data.from), to: format.plainDay(data.to) })}
      </p>
      {totals.leads === 0 ? (
        <EmptyState title={data.custom ? t('emptyCustom') : t('empty', { n: data.range })} />
      ) : (
        <>
          <KpiStrip>
            <Kpi label={t('col.leads')} value={format.number(totals.leads)} />
            <Kpi label={t('col.mql')} value={format.number(totals.mql)} />
            <Kpi label={t('col.sql')} value={format.number(totals.sql)} />
            <Kpi label={t('col.notQualified')} value={format.number(totals.notQualified)} />
            <Kpi label={t('col.mqlRate')} value={rate(totals.mqlRate)} />
            <Kpi label={t('col.sqlRate')} value={rate(totals.sqlRate)} />
          </KpiStrip>

          {notes.length > 0 ? (
            <Card>
              <h2 className="m-0 mb-3 font-heading text-section">{t('notes.title')}</h2>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {notes.map((n) => (
                  <li key={n} className="flex gap-2.5">
                    <i
                      aria-hidden="true"
                      className="mt-2 size-1.5 flex-none rounded-full bg-role-accent"
                    />
                    <UserText>{n}</UserText>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-6 wide:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card className="min-w-0">
              <PanelHead
                title={t('perDay.title')}
                caption={
                  peakDay >= 0
                    ? t('perDay.peak', {
                        n: points[peakDay]?.count ?? 0,
                        day: points[peakDay]?.label ?? '',
                      })
                    : ''
                }
              />
              <DayChart
                points={points}
                heightPx={220}
                label={t('perDay.label', { zone: format.zoneLabel() })}
                tableHeads={{ day: t('perDay.tableDay'), value: t('perDay.tableLeads') }}
                bestLabel={t('perDay.best', { n: points[peakDay]?.count ?? 0 })}
                hint={t('perDay.hint')}
              />
            </Card>
            <Card className="min-w-0">
              <PanelHead title={t('mix.title')} caption={t('mix.caption')} />
              <StatusMix
                label={t('mix.label')}
                total={totals.leads}
                format={{ number: (n) => format.number(n), percent: (r) => format.percent(r) }}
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

          <div className="grid grid-cols-1 gap-6 wide:grid-cols-2">
            <Card className="min-w-0">
              <PanelHead title={t('platformTitle')} caption={t('bySourceCaption')} />
              <RankedBars
                rows={rows}
                format={(n) => format.number(n)}
                hrefFor={(r) =>
                  r.kind === 'source' ? `/p/${projectId}/leads?source=${r.source}` : null
                }
                labelOf={(r) =>
                  r.kind === 'source' ? tSource(r.source) : t('otherSources', { n: r.sources })
                }
              />
            </Card>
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
          </div>

          <section className="min-w-0">
            <h2 className="m-0 mb-3 font-heading text-section">{t('sourceTitle')}</h2>
            <QualityTable
              label={t('sourceTable')}
              nameHead={t('col.source')}
              heads={heads}
              format={format}
              rows={data.bySource.map((row) => ({
                key: row.source,
                name: tSource(row.source),
                href: `/p/${projectId}/leads?source=${row.source}`,
                ...row,
              }))}
            />
          </section>
          <section className="min-w-0">
            <h2 className="m-0 mb-3 font-heading text-section">{t('campaignTitle')}</h2>
            <QualityTable
              label={t('campaignTable')}
              nameHead={t('col.campaign')}
              heads={heads}
              format={format}
              rows={data.byCampaign.map((row) => ({
                key: row.campaign ?? 'none',
                name: row.campaign ? <UserText>{row.campaign}</UserText> : t('noCampaign'),
                // A campaign opens the Leads search for its name; the "no campaign" bucket has nothing to search for.
                href: row.campaign
                  ? `/p/${projectId}/leads?q=${encodeURIComponent(row.campaign)}`
                  : undefined,
                ...row,
              }))}
            />
          </section>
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

function QualityTable({
  label,
  nameHead,
  heads,
  rows,
  format,
}: {
  label: string;
  nameHead: string;
  heads: Record<'leads' | 'new' | 'mql' | 'sql' | 'notQualified' | 'mqlRate' | 'sqlRate', string>;
  rows: ({ key: string; name: ReactNode; href?: string } & Quality)[];
  format: Formatter;
}) {
  return (
    <Card flush>
      <Table aria-label={label}>
        <thead>
          <tr>
            <Th>{nameHead}</Th>
            <Th num>{heads.leads}</Th>
            <Th num>{heads.new}</Th>
            <Th num>{heads.mql}</Th>
            <Th num>{heads.sql}</Th>
            <Th num>{heads.notQualified}</Th>
            <Th num>{heads.mqlRate}</Th>
            <Th num>{heads.sqlRate}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const cells = (
              <>
                <Td>
                  {row.href ? (
                    <Link href={row.href} className="text-role-ink no-underline">
                      {row.name}
                    </Link>
                  ) : (
                    row.name
                  )}
                </Td>
                <Td num>{format.number(row.leads)}</Td>
                <Td num>{format.number(row.new)}</Td>
                <Td num>{format.number(row.mql)}</Td>
                <Td num>{format.number(row.sql)}</Td>
                <Td num>{format.number(row.notQualified)}</Td>
                <Td num>{format.percent(row.mqlRate)}</Td>
                <Td num>{format.percent(row.sqlRate)}</Td>
              </>
            );
            // A row with a destination opens it on a click anywhere; its name is the real link for keyboards.
            return row.href ? (
              <ClickRow key={row.key} href={row.href}>
                {cells}
              </ClickRow>
            ) : (
              <tr key={row.key}>{cells}</tr>
            );
          })}
        </tbody>
      </Table>
    </Card>
  );
}
