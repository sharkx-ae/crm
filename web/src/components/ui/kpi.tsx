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

// Each metric is its own glass card. On a phone the strip scrolls sideways (one clean row, no orphan full-width
// tile); from 900px it becomes one row of equal cards. Each shows a small mono caps label over a large light Sora
// numeral (guide p18).
const TILE = [
  'flex min-w-[148px] flex-1 flex-col gap-2 rounded-card border border-role-line border-t-[3px] bg-role-panel p-4 shadow-sx rail:min-w-0 rail:gap-3 rail:p-5',
  // The coloured top line of the Leads cards, in the palette's three light colours, taking turns: Blue, Violet, Rose.
  // The 4th and 5th tiles (MQL rate, SQL rate) land on Blue and Violet, the colours of MQL and SQL.
  'border-t-yan-blue nth-[3n+2]:border-t-yan-violet nth-[3n]:border-t-yan-rose',
].join(' ');

/** One metric: its small caps label, then the figure. `hot` turns the figure to the accent (something needs attention). */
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
      <span className="yan-label whitespace-nowrap text-[11px] text-role-ink-muted">{label}</span>
      <span
        className={cx(
          'font-numeral text-[32px] leading-none tabular-nums rail:text-[40px]',
          hot && 'text-role-accent',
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
    <div className="flex gap-3 overflow-x-auto scrollbar-none rail:grid rail:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] rail:overflow-visible">
      {tiles}
    </div>
  );
}
