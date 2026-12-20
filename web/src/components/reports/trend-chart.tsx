import { cx } from '../../lib/cx.ts';
import { axisIndices, niceMax, peakIndex } from './day-chart.tsx';
import { AXIS_BAND } from './report-charts.tsx';

// Leads per day for Reports (R14): one column per day and, when there is a period before, a dashed line for the same day
// of that period. Two series at most. Inline SVG, no chart library. Built so nothing is clipped: the plot has its own
// height, the label band sits under it, and the wrapper only has a minimum height (plot + band + the room above the
// plot for the best-day label), so a long label or a narrow phone never cuts the last bar or the baseline.
// Time runs oldest to newest from the left, also in Arabic (the plot is dir="ltr"); the words around it follow the page.

export type TrendPoint = {
  key: string;
  label: string;
  /** The tooltip: the day and its leads. */
  title: string;
  count: number;
  previous: number | null;
};

/** The room above the plot for the best-day label, in px. */
export const HEAD_ROOM = 28;

const VIEW_W = 300;
const VIEW_H = 100;
const GAP = 1.5;

/** The minimum height of the whole chart: the room above, the plot and the label band. */
export const trendMinHeight = (plotPx: number) => HEAD_ROOM + plotPx + AXIS_BAND;

function columnPath(x: number, w: number, h: number): string {
  const y = VIEW_H - h;
  const r = Math.min(1.6, w / 2, h);
  return `M${x},${VIEW_H}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${VIEW_H}Z`;
}

export function TrendChart({
  points,
  plotPx = 220,
  label,
  bestLabel,
  hint,
  legend,
  tableHeads,
}: {
  points: readonly TrendPoint[];
  plotPx?: number;
  /** What the chart shows, for screen readers. */
  label: string;
  /** The words on the best day's bar ("Best day: 4"). */
  bestLabel: string;
  hint: string;
  /** The two legend words; `previous` is null when there is no period before to draw. */
  legend: { current: string; previous: string | null };
  tableHeads: { day: string; value: string; previous: string };
}) {
  const n = points.length;
  const hasPrevious = legend.previous !== null && points.some((p) => (p.previous ?? 0) > 0);
  const top = niceMax(
    Math.max(
      0,
      ...points.map((p) => p.count),
      ...(hasPrevious ? points.map((p) => p.previous ?? 0) : []),
    ),
  );
  const peak = peakIndex(points);
  const step = VIEW_W / Math.max(n, 1);
  const w = Math.max(step - GAP, 1);
  const y = (c: number) => VIEW_H - (Math.min(Math.max(c, 0), top) / top) * VIEW_H;
  const x = (i: number) => ((i + 0.5) / Math.max(n, 1)) * 100;
  const labelStep = n <= 10 ? 2 : 7;
  const axis = axisIndices(n, labelStep);
  const ticks = top === 1 ? [0, 1] : [0, top / 2, top];
  const edge = (i: number) => (i < 3 ? 'start' : i > n - 4 ? 'end' : 'middle');
  const line = hasPrevious
    ? points.map((p, i) => `${(i + 0.5) * step},${y(p.previous ?? 0)}`).join(' ')
    : '';

  return (
    <figure
      data-print-block
      data-chart="trend"
      className="m-0 flex min-w-0 flex-col"
      style={{ minBlockSize: trendMinHeight(plotPx) }}
    >
      <ul
        data-part="legend"
        className="m-0 mb-2 flex list-none flex-wrap items-center gap-x-5 gap-y-1 p-0 text-label text-role-ink-muted"
      >
        <li className="flex items-center gap-2">
          <i aria-hidden="true" className="size-2.5 flex-none rounded-sm bg-role-accent-mid" />
          {legend.current}
        </li>
        {hasPrevious ? (
          <li className="flex items-center gap-2">
            <i
              aria-hidden="true"
              className="block w-4 flex-none border-role-ink-muted border-t-2 border-dashed"
            />
            {legend.previous}
          </li>
        ) : null}
      </ul>
      <div dir="ltr" className="flex" style={{ paddingBlockStart: HEAD_ROOM }}>
        <div aria-hidden="true" className="relative w-7 flex-none" style={{ blockSize: plotPx }}>
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute end-2 translate-y-1/2 text-label text-role-ink-muted tabular-nums"
              style={{ insetBlockEnd: `${(t / top) * 100}%` }}
            >
              {t}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ blockSize: plotPx }}>
          {ticks.slice(1).map((t) => (
            <i
              key={t}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-role-line/70 border-t"
              style={{ insetBlockEnd: `${(t / top) * 100}%` }}
            />
          ))}
          <svg
            role="img"
            aria-label={label}
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            preserveAspectRatio="none"
            className="relative block size-full overflow-visible border-role-line-strong border-b"
            data-chart-svg="trend"
          >
            {points.map((p, i) => {
              const h = VIEW_H - y(p.count);
              if (h <= 0) return null;
              return (
                <path
                  key={p.key}
                  d={columnPath(i * step + GAP / 2, w, h)}
                  className={i === peak ? 'fill-role-accent' : 'fill-role-accent-mid'}
                  data-part="column"
                  data-peak={i === peak ? '' : undefined}
                />
              );
            })}
            {hasPrevious ? (
              <polyline
                points={line}
                fill="none"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="stroke-role-ink-muted"
                data-part="previous-line"
              />
            ) : null}
          </svg>
          {/* One hover column per day: a soft band and a native tooltip with the day and its leads. */}
          <div aria-hidden="true" className="absolute inset-0 flex">
            {points.map((p) => (
              <div key={p.key} title={p.title} className="group/day min-w-0 flex-1">
                <span className="block size-full bg-role-ink/[0.05] opacity-0 transition-opacity duration-150 group-hover/day:opacity-100" />
              </div>
            ))}
          </div>
          {peak >= 0 ? (
            <span
              aria-hidden="true"
              className={cx(
                'pointer-events-none absolute whitespace-nowrap font-heading text-label text-role-accent',
                edge(peak) === 'middle' && '-translate-x-1/2 rtl:-translate-x-1/2',
              )}
              style={{
                ...(edge(peak) === 'end'
                  ? { insetInlineEnd: 0 }
                  : { insetInlineStart: edge(peak) === 'start' ? 0 : `${x(peak)}%` }),
                insetBlockEnd: `calc(${((points[peak]?.count ?? 0) / top) * 100}% + 6px)`,
              }}
            >
              {bestLabel}
            </span>
          ) : null}
        </div>
      </div>
      <div
        dir="ltr"
        aria-hidden="true"
        data-part="axis"
        className="relative ms-7 flex-none"
        style={{ blockSize: AXIS_BAND }}
      >
        {axis.map((i) => (
          <span
            key={i}
            className={cx(
              'absolute top-1.5 whitespace-nowrap text-label text-role-ink-muted',
              i !== n - 1 && '-translate-x-1/2 rtl:-translate-x-1/2',
              labelStep === 7 && ((n - 1 - i) / 7) % 2 === 1 && 'max-sm:hidden',
            )}
            style={i === n - 1 ? { insetInlineEnd: 0 } : { insetInlineStart: `${x(i)}%` }}
          >
            {points[i]?.label}
          </span>
        ))}
      </div>
      <p data-part="hint" className="m-0 mt-1 text-label text-role-ink-muted">
        {hint}
      </p>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{tableHeads.day}</th>
              <th scope="col">{tableHeads.value}</th>
              {hasPrevious ? <th scope="col">{tableHeads.previous}</th> : null}
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.key}>
                <td>{p.label}</td>
                <td>{p.count}</td>
                {hasPrevious ? <td>{p.previous ?? 0}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
