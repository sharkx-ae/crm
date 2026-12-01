import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cx } from '../../lib/cx.ts';

// Brand rule: at most six KPI tiles above the fold (KpiStrip's type enforces it; at runtime a seventh is dropped).
export const MAX_KPI_TILES = 6;

// Each metric is its own stat card: two across under 900px (a lone last card across), one row of equal cards from
// 900px. Each shows a small caps label over a large figure.
const TILE = [
  'flex min-w-0 flex-col gap-1.5 rounded-card border border-sx-border border-t-[3px] bg-sx-paper px-4 pt-3.5 pb-4 shadow-sx',
  // The top edge takes turns through the red shades and ink.
  'border-t-sx-red nth-[3n+2]:border-t-sx-red-strong nth-[3n]:border-t-sx-red-deep',
  'last:odd:col-span-full rail:last:odd:col-span-1',
].join(' ');

/** One metric: its small caps label, then the figure. `hot` turns the figure red (something needs attention). */
export function Kpi({
  label,
  value,
  hot = false,
}: {
  label: string;
  value: ReactNode;
  hot?: boolean;
}) {
  return (
    <div className={TILE}>
      <span className="whitespace-nowrap font-label text-label uppercase tracking-wide text-sx-muted">
        {label}
      </span>
      <span
        className={cx(
          'font-heading text-hero leading-none tabular-nums nth-[3n+1]:text-sx-red nth-[3n+2]:text-sx-red-strong nth-[3n]:text-sx-red-deep',
          hot && 'text-sx-red',
        )}
      >
        {value}
      </span>
    </div>
  );
}

// One tile: a <Kpi>, or `cond && <Kpi/>` for the conditional ones (the client's "Waiting for review").
type Tile = ReactElement | false | null | undefined;

/**
 * One to six tiles, as a tuple, so a seventh is a TYPE ERROR rather than a tile that silently disappears (it would be
 * the last one, which is usually the conditional "needs attention" tile). `.map()` output is an unbounded array and
 * does not fit: a strip is a fixed set of metrics, written out.
 */
export type KpiTiles = Tile | readonly [Tile, Tile?, Tile?, Tile?, Tile?, Tile?];

// Fragments hold tiles too: unwrap them, or `<><Kpi/>…</>` would count as one child and dodge the cap.
function flatten(nodes: ReactNode, path = ''): ReactElement[] {
  return Children.toArray(nodes).flatMap((node, i) => {
    const key = `${path}${i}`;
    if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) {
      return flatten(node.props.children, `${key}.`);
    }
    return isValidElement(node) ? [cloneElement(node, { key })] : [];
  });
}

/** A row of separate stat cards. */
export function KpiStrip({ children }: { children: KpiTiles }) {
  // The type already forbids more than six; this is the backstop for what the type cannot see (a spread array).
  const tiles = flatten(children).slice(0, MAX_KPI_TILES);
  return (
    <div className="grid grid-cols-2 gap-3 rail:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
      {tiles}
    </div>
  );
}
