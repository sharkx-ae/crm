import type { ReactNode } from 'react';

// Two small charts for Reports, drawn in HTML and CSS (no chart library). Every bar has its value written out
// (a title for hover, and the numbers in the legend or the table a screen reader reaches), colour is never the only cue.

export type MixPart = { key: string; label: string; count: number; dot: string };

/** One stacked bar: how the window's leads split by qualification, with a labelled legend under it. */
export function StatusMix({
  parts,
  total,
  format,
  label,
}: {
  parts: readonly MixPart[];
  total: number;
  format: { number: (n: number) => string; percent: (r: number) => string };
  label: string;
}) {
  return (
    <figure className="m-0 flex flex-col gap-4">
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
      <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-3 p-0">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2">
            <i aria-hidden="true" className={`size-2.5 flex-none rounded-full ${p.dot}`} />
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <span className="font-heading tabular-nums">{format.number(p.count)}</span>
            <span className="w-12 text-end text-label text-role-ink-muted tabular-nums">
              {total > 0 ? format.percent(p.count / total) : ''}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Leads by hour of the day, 24 columns. The busiest hour is the accent; a few hours are labelled underneath. */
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
  const max = Math.max(1, ...counts);
  const peak = counts.some((c) => c > 0) ? counts.indexOf(Math.max(...counts)) : -1;
  return (
    <figure className="m-0">
      <div dir="ltr" role="img" aria-label={label} className="flex h-40 items-end gap-[3px]">
        {counts.map((c, h) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: the hour is the identity of a column
            key={h}
            title={`${hourLabel(h)}: ${c}`}
            className={`min-h-px flex-1 rounded-t-sm ${h === peak ? 'bg-role-accent' : 'bg-role-accent-mid'}`}
            style={{ blockSize: c === 0 ? '1px' : `${Math.max((c / max) * 100, 4)}%` }}
          />
        ))}
      </div>
      <div
        dir="ltr"
        aria-hidden="true"
        className="mt-1.5 flex justify-between text-label text-role-ink-muted tabular-nums"
      >
        {[0, 6, 12, 18, 23].map((h) => (
          <span key={h}>{hourLabel(h)}</span>
        ))}
      </div>
      <figcaption className="mt-2 text-label text-role-ink-muted">{caption}</figcaption>
      <table className="sr-only">
        <thead>
          <tr>
            <th>{tableHeads.hour}</th>
            <th>{tableHeads.value}</th>
          </tr>
        </thead>
        <tbody>
          {counts.map((c, h) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the hour is the identity of a row
            <tr key={h}>
              <td>{hourLabel(h)}</td>
              <td>{c}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
