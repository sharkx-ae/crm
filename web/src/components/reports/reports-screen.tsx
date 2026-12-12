import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import type { Formatter } from '../../lib/i18n/format.ts';
import { UserText } from '../ui/bidi.tsx';
import { Card } from '../ui/card.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { type RangeTab, RangeTabs } from './range-tabs.tsx';

// Reports (F13b). Two tables, source and campaign, for the last 7, 30 or 90 local days.
// No page title, no KPI strip, no bars, no primary button, no export.

type Quality = {
  leads: number;
  new: number;
  mql: number;
  sql: number;
  notQualified: number;
  mqlRate: number;
  sqlRate: number;
};

export async function ReportsScreen({
  data,
  range,
  format,
  filters,
}: {
  data: ReportsBreakdown;
  range: RangeTab;
  format: Formatter;
  /** The date and source bar (a client component). */
  filters?: ReactNode;
}) {
  const t = await getTranslations('reports.breakdown');
  const tSource = await getTranslations('common.source');
  const heads = {
    leads: t('col.leads'),
    new: t('col.new'),
    mql: t('col.mql'),
    sql: t('col.sql'),
    notQualified: t('col.notQualified'),
    mqlRate: t('col.mqlRate'),
    sqlRate: t('col.sqlRate'),
  };
  const empty = data.bySource.length === 0 && data.byCampaign.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <RangeTabs value={data.custom ? '' : range} />
      {filters}
      <p className="m-0 text-label text-role-ink-muted">
        {t('caption', { from: format.plainDay(data.from), to: format.plainDay(data.to) })}
      </p>
      {empty ? (
        <EmptyState title={data.custom ? t('emptyCustom') : t('empty', { n: data.range })} />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6">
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
                ...counts(row),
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
                ...counts(row),
              }))}
            />
          </section>
        </div>
      )}
    </div>
  );
}

const counts = (row: Quality) => ({
  leads: row.leads,
  new: row.new,
  mql: row.mql,
  sql: row.sql,
  notQualified: row.notQualified,
  mqlRate: row.mqlRate,
  sqlRate: row.sqlRate,
});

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
  rows: ({ key: string; name: ReactNode } & Quality)[];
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
          {rows.map((row) => (
            <tr key={row.key}>
              <Td>{row.name}</Td>
              <Td num>{format.number(row.leads)}</Td>
              <Td num>{format.number(row.new)}</Td>
              <Td num>{format.number(row.mql)}</Td>
              <Td num>{format.number(row.sql)}</Td>
              <Td num>{format.number(row.notQualified)}</Td>
              <Td num>{format.percent(row.mqlRate)}</Td>
              <Td num>{format.percent(row.sqlRate)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
