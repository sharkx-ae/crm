'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { createFormat } from '../../lib/i18n/format.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import type { Locale } from '../../lib/i18n/routing.ts';
import {
  DIM_SORT_KEYS,
  type DimKey,
  type DimRow,
  type DimSortKey,
  periodChange,
  sortDimRows,
  TOP_ROWS,
} from '../../lib/reports/dimensions.ts';
import { NO_SORT, nextSort, type Sort } from '../../lib/sort.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { ClickRow } from '../ui/click-row.tsx';
import { Select } from '../ui/select.tsx';
import { SortTh, Table, Td, Th } from '../ui/table.tsx';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';
import { ChangeText } from './change-text.tsx';

// The dimension table of Reports (R14): one panel, a segmented control for Source, Campaign, Owner (staff only) and
// Status, the same columns for each. Every header sorts, the top 10 rows show with "Show all" for the rest. Under 900px
// the rows stack as cards. In print every dimension is written out in full (the screen's tabs are hidden by CSS).

export type Dimension = {
  key: DimKey;
  /** The tab and the first column's head ("Source"). */
  title: string;
  /** The table's accessible name. */
  tableLabel: string;
  rows: DimRow[];
};

export function DimensionTable({
  dimensions,
  total,
  days,
  timeZone,
}: {
  dimensions: Dimension[];
  /** The window's leads, for the Share column. */
  total: number;
  /** The length of the window, for "vs previous N days". */
  days: number;
  timeZone: string;
}) {
  const t = useTranslations('reports.breakdown');
  const tOverview = useTranslations('reports.overview');
  const tDuration = useTranslations('common.duration');
  const locale = useLocale() as Locale;
  const format = createFormat({ locale, timeZone });
  const [active, setActive] = useState<DimKey>(dimensions[0]?.key ?? 'source');
  const [sort, setSort] = useState<Sort<DimSortKey>>(NO_SORT);
  const [expanded, setExpanded] = useState(false);
  const current = dimensions.find((d) => d.key === active) ?? dimensions[0];
  if (!current) return null;

  const heads: Record<DimSortKey, string> = {
    name: current.title,
    leads: t('col.leads'),
    share: t('col.share'),
    mql: t('col.mql'),
    sql: t('col.sql'),
    notQualified: t('col.notQualified'),
    mqlRate: t('col.mqlRate'),
    sqlRate: t('col.sqlRate'),
    medianReply: t('col.medianReply'),
    change: t('col.change'),
  };
  const onSort = (key: DimSortKey) => setSort((s) => nextSort(s, key));
  const pick = (value: string) => {
    setActive(value as DimKey);
    setExpanded(false);
  };

  const rowsOf = (d: Dimension, all: boolean) => {
    const sorted = sortDimRows(d.rows, sort, total, locale);
    return all || expanded ? sorted : sorted.slice(0, TOP_ROWS);
  };
  const hidden = Math.max(0, current.rows.length - TOP_ROWS);

  const reply = (m: number | null) =>
    m === null
      ? format.number(null)
      : m < 1
        ? tOverview('underMinute')
        : format.duration(m, (k, v) => tDuration(k as 'min' | 'h' | 'hMin', v));
  const change = (row: DimRow) => {
    const c = periodChange(row.leads, row.previousLeads);
    const text =
      c.kind === 'none'
        ? t('vsPrevious.none')
        : c.kind === 'same'
          ? t('vsPrevious.same', { days })
          : t('vsPrevious.change', { pct: format.percent(c.ratio), days });
    return (
      <ChangeText
        change={c}
        text={c.kind === 'up' || c.kind === 'down' ? format.percent(c.ratio) : '—'}
        title={text}
        upLabel={t('vsPrevious.up')}
        downLabel={t('vsPrevious.down')}
      />
    );
  };
  const name = (row: DimRow) =>
    row.href ? (
      <Link
        href={row.href}
        title={row.title}
        className="min-w-0 break-words text-role-ink no-underline"
      >
        {row.label}
      </Link>
    ) : (
      <span title={row.title} className="min-w-0 break-words">
        {row.label}
      </span>
    );

  const table = (d: Dimension, all: boolean, interactive: boolean) => (
    <Table aria-label={d.tableLabel}>
      <thead>
        <tr>
          {DIM_SORT_KEYS.map((k) => {
            const num = k !== 'name';
            return interactive ? (
              <SortTh
                key={k}
                sortKey={k}
                active={sort.sort}
                dir={sort.dir}
                onSort={onSort}
                label={t('dim.sortBy', { column: k === 'name' ? d.title : heads[k] })}
                num={num}
              >
                {k === 'name' ? d.title : heads[k]}
              </SortTh>
            ) : (
              <Th key={k} num={num}>
                {k === 'name' ? d.title : heads[k]}
              </Th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rowsOf(d, all).map((row) => {
          const cells = (
            <>
              <Td>{name(row)}</Td>
              <Td num>{format.number(row.leads)}</Td>
              <Td num>{total > 0 ? format.percent(row.leads / total) : format.number(null)}</Td>
              <Td num>{format.number(row.mql)}</Td>
              <Td num>{format.number(row.sql)}</Td>
              <Td num>{format.number(row.notQualified)}</Td>
              <Td num>{format.percent(row.mqlRate)}</Td>
              <Td num>{format.percent(row.sqlRate)}</Td>
              <Td num>{reply(row.medianReplyMin)}</Td>
              <Td num>{change(row)}</Td>
            </>
          );
          return row.href && interactive ? (
            <ClickRow key={row.key} href={row.href}>
              {cells}
            </ClickRow>
          ) : (
            <tr key={row.key}>{cells}</tr>
          );
        })}
      </tbody>
    </Table>
  );

  const cards = (d: Dimension) => (
    <ul aria-label={d.tableLabel} className="m-0 flex list-none flex-col gap-3 p-0 print:hidden">
      {rowsOf(d, false).map((row) => (
        <li
          key={row.key}
          data-part="card"
          className="rounded-card border border-role-line bg-role-page p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="min-w-0 font-heading">{name(row)}</span>
            <span className="flex-none font-numeral text-[22px] tabular-nums">
              {format.number(row.leads)}
            </span>
          </div>
          <dl className="m-0 mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-label">
            {(
              [
                ['share', total > 0 ? format.percent(row.leads / total) : format.number(null)],
                ['mql', format.number(row.mql)],
                ['sql', format.number(row.sql)],
                ['notQualified', format.number(row.notQualified)],
                ['mqlRate', format.percent(row.mqlRate)],
                ['sqlRate', format.percent(row.sqlRate)],
                ['medianReply', reply(row.medianReplyMin)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col">
                <dt className="text-role-ink-muted">{heads[k]}</dt>
                <dd className="m-0 tabular-nums">{v}</dd>
              </div>
            ))}
            <div className="flex min-w-0 flex-col">
              <dt className="text-role-ink-muted">{heads.change}</dt>
              <dd className="m-0">{change(row)}</dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 print:hidden">
        <h2 className="m-0 font-heading text-section">{t('dimTitle')}</h2>
        <Tabs value={active} onValueChange={pick}>
          <TabsList label={t('dim.label')} className="gap-4 rail:gap-6">
            {dimensions.map((d) => (
              <TabsTrigger key={d.key} value={d.key}>
                <span className="inline-flex min-h-11 items-center rail:min-h-0">{d.title}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsPanel value={active}>{null}</TabsPanel>
        </Tabs>
      </div>
      {/* Phone and tablet: a sort control and the rows as cards. */}
      <div className="flex flex-col gap-3 rail:hidden print:hidden">
        <Select
          className="min-h-11"
          aria-label={t('dim.sortCards')}
          value={sort.sort ? `${sort.sort}:${sort.dir}` : ''}
          onValueChange={(v) => {
            const [key, dir] = v.split(':');
            setSort(
              key ? { sort: key as DimSortKey, dir: dir === 'desc' ? 'desc' : 'asc' } : NO_SORT,
            );
          }}
          options={[
            { value: '', label: t('dim.sortCards') },
            ...DIM_SORT_KEYS.filter((k) => k !== 'name').map((k) => ({
              value: `${k}:desc`,
              label: heads[k],
            })),
          ]}
        />
        {cards(current)}
      </div>
      {/* From 900px: the table; its card is flush so the header runs edge to edge. */}
      <div
        className="hidden overflow-hidden rounded-field rail:block print:hidden"
        data-part="screen-table"
      >
        {table(current, false, true)}
      </div>
      {hidden > 0 ? (
        <div className="flex justify-center print:hidden">
          <Button
            variant="ghost"
            className="min-h-11"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? t('showLess') : t('showAll')}
          </Button>
        </div>
      ) : null}
      {/* Print: every dimension in full, one after the other. */}
      <div className="hidden print:flex print:flex-col print:gap-6" data-part="print-tables">
        {dimensions.map((d) => (
          <section key={d.key} className="min-w-0">
            <h3 className="m-0 mb-2 font-heading text-section">
              {t('export.printDimension', { name: d.title })}
            </h3>
            {table(d, true, false)}
          </section>
        ))}
      </div>
    </Card>
  );
}
