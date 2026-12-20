import type { ReactNode } from 'react';
import { cx } from '../../lib/cx.ts';

// The small charts of Reports, drawn in HTML and CSS (no chart library). Every bar has its value written out (a title
// for hover, and the numbers in the legend or the table a screen reader reaches), and colour is never the only cue.
// Layout rule (R14): a chart's height is its plot plus its label band, and nothing is a fixed box around both, so the
// last bar, the baseline and the labels under it are never cut off at any width, in RTL or in print.

/** The band under a plot for its axis labels, in px. A chart's minimum height is its plot plus this band. */
export const AXIS_BAND = 28;

export type MixPart = { key: string; label: string; count: number; dot: string };

/** One horizontal bar of the statuses with a labelled legend: counts and shares, so colour is never the only cue. */
export function StatusFunnel({
  parts,
  total,
  format,
  label,
  tableHeads,
}: {
  parts: readonly MixPart[];
  total: number;
  format: { number: (n: number) => string; percent: (r: number) => string };
  label: string;
  tableHeads: { status: string; count: string; share: string };
}) {
  return (
    <figure data-print-block className="m-0 flex flex-col gap-4">
      <div
        role="img"
        aria-label={label}
        className="flex h-3 w-full overflow-hidden rounded-full bg-role-line"
      >
        {total > 0
          ? parts.map((p) =>
              p.count > 0 ? (
                <i
                  key={p.key}
                  title={`${p.label}: ${format.number(p.count)}`}
                  className={p.dot}
                  style={{ inlineSize: `${(p.count / total) * 100}%` }}
                />
              ) : null,
            )
          : null}
      </div>
      <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-3 p-0 min-[420px]:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2">
            <i aria-hidden="true" className={`size-2.5 flex-none rounded-full ${p.dot}`} />
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <span className="font-heading tabular-nums">{format.number(p.count)}</span>
            <span className="w-14 text-end text-label text-role-ink-muted tabular-nums">
              {total > 0 ? format.percent(p.count / total) : ''}
            </span>
          </li>
        ))}
      </ul>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{tableHeads.status}</th>
              <th scope="col">{tableHeads.count}</th>
              <th scope="col">{tableHeads.share}</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => (
              <tr key={p.key}>
                <td>{p.label}</td>
                <td>{format.number(p.count)}</td>
                <td>{total > 0 ? format.percent(p.count / total) : format.number(0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/**
 * A row of columns on one baseline (leads by hour, leads by weekday). The busiest column is the accent. `axis` lists
 * the columns that get a label underneath; a label is placed under its own column in a band of its own.
 */
export function ColumnBars({
  counts,
  label,
  columnLabel,
  axis,
  tableHeads,
  caption,
  plotPx = 160,
  gapPx = 3,
  kind,
}: {
  counts: readonly number[];
  label: string;
  /** The name of column `i` for its tooltip and its table row ("14:00", "Mon"). */
  columnLabel: (i: number) => string;
  /** The columns that carry a visible label under them. */
  axis: readonly number[];
  tableHeads: { name: string; value: string };
  caption: ReactNode;
  plotPx?: number;
  gapPx?: number;
  kind: 'hours' | 'weekdays';
}) {
  const max = Math.max(1, ...counts);
  const peak = counts.some((c) => c > 0) ? counts.indexOf(Math.max(...counts)) : -1;
  const n = counts.length;
  return (
    <figure data-print-block data-chart={kind} className="m-0 min-w-0">
      <div dir="ltr" role="img" aria-label={label} className="flex flex-col">
        {/* The plot: its own height, a hairline baseline, and a pixel of room so the baseline is never trimmed. */}
        <div
          data-part="plot"
          className="flex items-end border-role-line-strong border-b pb-px"
          style={{ blockSize: plotPx, columnGap: gapPx }}
        >
          {counts.map((c, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: the position is the identity of a column
              key={i}
              title={`${columnLabel(i)}: ${c}`}
              data-part="column"
              data-peak={i === peak ? '' : undefined}
              className={cx(
                'min-h-px min-w-0 flex-1 rounded-t-sm',
                i === peak ? 'bg-role-accent' : 'bg-role-accent-mid',
              )}
              style={{ blockSize: c === 0 ? '1px' : `${Math.max((c / max) * 100, 4)}%` }}
            />
          ))}
        </div>
        {/* The label band: every label sits under its own column. */}
        <div
          data-part="axis"
          aria-hidden="true"
          className="relative text-label text-role-ink-muted tabular-nums"
          style={{ blockSize: AXIS_BAND }}
        >
          {axis.map((i) => (
            <span
              key={i}
              className="absolute top-1.5 -translate-x-1/2 rtl:-translate-x-1/2 whitespace-nowrap"
              style={{ insetInlineStart: `${((i + 0.5) / n) * 100}%` }}
            >
              {columnLabel(i)}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="mt-1 text-label text-role-ink-muted">{caption}</figcaption>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{tableHeads.name}</th>
              <th scope="col">{tableHeads.value}</th>
            </tr>
          </thead>
          <tbody>
            {counts.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the position is the identity of a row
              <tr key={i}>
                <td>{columnLabel(i)}</td>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/** Leads by hour of the day, 24 columns, a few hours labelled underneath. */
export function HourBars({
  counts,
  label,
  hourLabel,
  tableHeads,
  caption,
}: {
  counts: readonly number[];
  label: string;
  /** "14:00" for the hour, in the page's own number style. */
  hourLabel: (hour: number) => string;
  tableHeads: { hour: string; value: string };
  caption: ReactNode;
}) {
  return (
    <ColumnBars
      kind="hours"
      counts={counts}
      label={label}
      columnLabel={hourLabel}
      axis={[0, 6, 12, 18, 23]}
      tableHeads={{ name: tableHeads.hour, value: tableHeads.value }}
      caption={caption}
    />
  );
}

/** Leads by weekday, 7 columns, Monday first, every one labelled. */
export function WeekdayBars({
  counts,
  label,
  dayLabel,
  tableHeads,
  caption,
}: {
  counts: readonly number[];
  label: string;
  dayLabel: (index: number) => string;
  tableHeads: { day: string; value: string };
  caption: ReactNode;
}) {
  return (
    <ColumnBars
      kind="weekdays"
      counts={counts}
      label={label}
      columnLabel={dayLabel}
      axis={counts.map((_, i) => i)}
      tableHeads={{ name: tableHeads.day, value: tableHeads.value }}
      caption={caption}
      gapPx={8}
    />
  );
}

export type ReplyBucket = { key: string; label: string; count: number };

/** First-reply time: the median and the 90th percentile, then how many leads fell in each time band. */
export function ResponseTime({
  figures,
  buckets,
  format,
  label,
  tableHead,
  valueHead,
  caption,
}: {
  figures: readonly { key: string; label: string; value: string }[];
  buckets: readonly ReplyBucket[];
  format: { number: (n: number) => string; percent: (r: number) => string };
  label: string;
  tableHead: string;
  valueHead: string;
  caption: ReactNode;
}) {
  const total = buckets.reduce((n, b) => n + b.count, 0);
  const max = Math.max(1, ...buckets.map((b) => b.count));
  return (
    <figure data-print-block data-chart="response" className="m-0 flex flex-col gap-4">
      <dl className="m-0 grid grid-cols-2 gap-3">
        {figures.map((f) => (
          <div key={f.key} className="min-w-0">
            <dt className="yan-label text-[11px] text-role-ink-muted">{f.label}</dt>
            <dd className="m-0 mt-1 font-numeral text-[28px] leading-none tabular-nums">
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
      <ul aria-label={label} className="m-0 flex list-none flex-col gap-3 p-0">
        {buckets.map((b) => (
          <li key={b.key} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0">{b.label}</span>
              <span className="flex-none tabular-nums">
                <span className="font-heading">{format.number(b.count)}</span>
                <span className="ms-2 text-label text-role-ink-muted">
                  {total > 0 ? format.percent(b.count / total) : ''}
                </span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-role-line">
              <i
                className="block h-full rounded-full bg-role-accent-mid"
                style={{ inlineSize: `${(b.count / max) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      <figcaption className="text-label text-role-ink-muted">{caption}</figcaption>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{tableHead}</th>
              <th scope="col">{valueHead}</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.key}>
                <td>{b.label}</td>
                <td>{b.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
