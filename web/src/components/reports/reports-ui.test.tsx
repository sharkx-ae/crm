// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import common from '../../../messages/en/common.json';
import reports from '../../../messages/en/reports.json';
import type { DimRow } from '../../lib/reports/dimensions.ts';
import { renderIntl } from '../../test/render.tsx';
import { ChangeText } from './change-text.tsx';
import { DimensionTable } from './dimension-table.tsx';
import { printAs } from './export-menu.tsx';
import { AXIS_BAND, HourBars, WeekdayBars } from './report-charts.tsx';
import { HEAD_ROOM, TrendChart, trendMinHeight } from './trend-chart.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const extra = { reports, common };

const days = (counts: number[], previous: (number | null)[] = []) =>
  counts.map((count, i) => ({
    key: `d${i}`,
    label: `day ${i}`,
    title: `day ${i}: ${count}`,
    count,
    previous: previous[i] ?? null,
  }));
const trend = (counts: number[], previous: (number | null)[] = [], plotPx = 220) =>
  renderIntl(
    <TrendChart
      points={days(counts, previous)}
      plotPx={plotPx}
      label="Leads per day"
      bestLabel="Best day: 4"
      hint="Each bar is one day."
      legend={{ current: 'This period', previous: previous.length ? 'Previous 7 days' : null }}
      tableHeads={{ day: 'Day', value: 'Leads', previous: 'Previous 7 days' }}
    />,
  ).container;

describe('TrendChart (R14: no clipping)', () => {
  it('its minimum height holds the room above, the plot and the label band', () => {
    const c = trend([1, 2, 3, 4, 0, 1, 2], [], 200);
    const figure = c.querySelector('[data-chart="trend"]') as HTMLElement;
    expect(figure.style.minBlockSize).toBe(`${trendMinHeight(200)}px`);
    expect(trendMinHeight(200)).toBe(HEAD_ROOM + 200 + AXIS_BAND);
    // The wrapper has only a minimum: a taller label never gets cut by a fixed box.
    expect(figure.style.blockSize).toBe('');
    const axis = c.querySelector('[data-part="axis"]') as HTMLElement;
    expect(axis.style.blockSize).toBe(`${AXIS_BAND}px`);
  });

  it('sizes the svg with a viewBox and lets it overflow its box instead of clipping', () => {
    const c = trend([1, 2, 3, 4, 0, 1, 2]);
    const svg = c.querySelector('svg[data-chart-svg="trend"]');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 300 100');
    expect(svg?.getAttribute('preserveAspectRatio')).toBe('none');
    expect(svg?.getAttribute('class')).toContain('overflow-visible');
  });

  it('draws the dashed previous-period line only when there is a previous period', () => {
    const without = trend([1, 2, 3, 4, 0, 1, 2]);
    expect(without.querySelector('[data-part="previous-line"]')).toBeNull();
    expect(without.textContent).not.toContain('Previous 7 days');
  });

  it('draws it dashed, with two legend items and a table column, when there is one', () => {
    const c = trend([1, 2, 3, 4, 0, 1, 2], [2, 2, 2, 2, 2, 2, 2]);
    const line = c.querySelector('[data-part="previous-line"]');
    expect(line?.getAttribute('stroke-dasharray')).toBe('4 3');
    expect(c.querySelectorAll('[data-part="legend"] li')).toHaveLength(2);
    expect(c.querySelectorAll('table thead th')).toHaveLength(3);
  });

  it('marks the best day and has a text table with every day', () => {
    const c = trend([1, 2, 3, 4, 0, 1, 2]);
    expect(c.querySelectorAll('[data-part="column"][data-peak]')).toHaveLength(1);
    expect(c.querySelectorAll('table tbody tr')).toHaveLength(7);
  });
});

describe('column charts (R14: no clipping)', () => {
  it('hours: a plot with its own height, a baseline, a label band and a text table', () => {
    const counts = Array.from({ length: 24 }, (_, h) => (h === 10 ? 5 : 1));
    const { container } = renderIntl(
      <HourBars
        counts={counts}
        label="Leads by hour"
        hourLabel={(h) => `${String(h).padStart(2, '0')}:00`}
        tableHeads={{ hour: 'Hour', value: 'Leads' }}
        caption="Peak"
      />,
    );
    const plot = container.querySelector('[data-part="plot"]') as HTMLElement;
    expect(plot.style.blockSize).toBe('160px');
    expect(plot.className).toContain('border-b');
    const axis = container.querySelector('[data-part="axis"]') as HTMLElement;
    expect(axis.style.blockSize).toBe(`${AXIS_BAND}px`);
    expect(container.querySelectorAll('[data-part="column"]')).toHaveLength(24);
    expect(container.querySelectorAll('[data-part="column"][data-peak]')).toHaveLength(1);
    expect(container.querySelectorAll('table tbody tr')).toHaveLength(24);
  });

  it('weekdays: seven columns, every one labelled, the busiest highlighted', () => {
    const { container } = renderIntl(
      <WeekdayBars
        counts={[1, 0, 7, 2, 0, 0, 1]}
        label="Leads by weekday"
        dayLabel={(i) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i] ?? ''}
        tableHeads={{ day: 'Weekday', value: 'Leads' }}
        caption="Busiest day"
      />,
    );
    expect(container.querySelectorAll('[data-part="column"]')).toHaveLength(7);
    expect(container.querySelectorAll('[data-part="axis"] span')).toHaveLength(7);
    const peak = container.querySelector('[data-part="column"][data-peak]');
    expect(peak?.getAttribute('title')).toBe('Wed: 7');
  });
});

describe('ChangeText', () => {
  it('names the direction in words as well as with an arrow', () => {
    const { container } = renderIntl(
      <ChangeText
        change={{ kind: 'up', ratio: 0.5 }}
        text="50.0% vs previous 7 days"
        upLabel="Up"
        downLabel="Down"
      />,
    );
    expect(container.textContent).toContain('Up: ');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('shows no arrow when there is nothing to compare with', () => {
    const { container } = renderIntl(
      <ChangeText
        change={{ kind: 'none' }}
        text="No previous period"
        upLabel="Up"
        downLabel="Down"
      />,
    );
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe('No previous period');
  });
});

const row = (key: string, leads: number, extra: Partial<DimRow> = {}): DimRow => ({
  key,
  label: `Row ${key}`,
  leads,
  new: 0,
  mql: 1,
  sql: 0,
  notQualified: 0,
  mqlRate: 0.5,
  sqlRate: 0,
  medianReplyMin: null,
  previousLeads: 0,
  ...extra,
});

describe('DimensionTable (R14)', () => {
  const many = Array.from({ length: 12 }, (_, i) => row(`s${i}`, 20 - i, { previousLeads: 10 }));
  const dims = [
    { key: 'source' as const, title: 'Source', tableLabel: 'Lead quality by source', rows: many },
    {
      key: 'campaign' as const,
      title: 'Campaign',
      tableLabel: 'Lead quality by campaign',
      rows: [row('c1', 4, { label: 'Campaign ending in 7812', title: 'Campaign ID: 23915047812' })],
    },
    {
      key: 'owner' as const,
      title: 'Owner',
      tableLabel: 'Lead quality by owner',
      rows: [row('o1', 4, { label: 'Sara' })],
    },
  ];
  const view = () =>
    renderIntl(<DimensionTable dimensions={dims} total={100} days={30} timeZone="Asia/Dubai" />, {
      extra,
    });
  const screenTable = () =>
    within(document.querySelector('[data-part="screen-table"]') as HTMLElement);

  it('shows the top 10 rows, then all of them on "Show all"', () => {
    view();
    expect(screenTable().getAllByRole('row')).toHaveLength(11); // header + 10
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screenTable().getAllByRole('row')).toHaveLength(13);
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screenTable().getAllByRole('row')).toHaveLength(11);
  });

  it('switches dimension from the segmented control, and keeps the name, never the id', () => {
    view();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Campaign' }), { button: 0 });
    fireEvent.click(screen.getByRole('tab', { name: 'Campaign' }));
    const table = screenTable();
    expect(table.getByText('Campaign ending in 7812')).toBeTruthy();
    expect(document.body.textContent).not.toContain('23915047812 ');
    expect(
      table.getByText('Campaign ending in 7812').closest('[title]')?.getAttribute('title'),
    ).toBe('Campaign ID: 23915047812');
  });

  it('a column header sorts and announces it with aria-sort', () => {
    view();
    const head = () => screenTable().getByRole('columnheader', { name: /Leads/ });
    expect(head().getAttribute('aria-sort')).toBeNull();
    fireEvent.click(screenTable().getByRole('button', { name: 'Sort by Leads' }));
    expect(head().getAttribute('aria-sort')).toBe('ascending');
    const firstRow = () => screenTable().getAllByRole('row')[1];
    expect(firstRow()?.textContent).toContain('Row s11');
    fireEvent.click(screenTable().getByRole('button', { name: 'Sort by Leads' }));
    expect(head().getAttribute('aria-sort')).toBe('descending');
    expect(firstRow()?.textContent).toContain('Row s0');
  });

  it('the change column says "none" for a row with no previous period and never prints infinity', () => {
    view();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Campaign' }), { button: 0 });
    fireEvent.click(screen.getByRole('tab', { name: 'Campaign' }));
    expect(document.body.textContent).not.toMatch(/Infinity|NaN/);
    const cells = screenTable().getAllByRole('cell');
    expect(cells.at(-1)?.textContent).toBe('—');
  });

  it('prints every dimension in full, hidden on screen', () => {
    view();
    const print = document.querySelector('[data-part="print-tables"]') as HTMLElement;
    expect(print.className).toContain('hidden');
    expect(print.className).toContain('print:flex');
    expect(within(print).getAllByRole('table', { hidden: true })).toHaveLength(3);
    expect(within(print).getAllByRole('row', { hidden: true }).length).toBeGreaterThan(12);
  });
});

describe('Download PDF', () => {
  it('names the file by the page title while the print dialog is open, then restores it', () => {
    document.title = 'YAN CRM';
    const seen: string[] = [];
    printAs('lumiere-report-2026-11-01-2026-11-30', () => seen.push(document.title));
    expect(seen).toEqual(['lumiere-report-2026-11-01-2026-11-30']);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.title).toBe('YAN CRM');
  });
});
