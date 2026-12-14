import type { Source } from '../../contracts/common.ts';
import { Icon } from '../ui/icons.tsx';
import { SOURCE_MARKS, type SourceMarkShape } from './source-marks.ts';

const TILE = 22;

/** Lead sources, plus Facebook, Instagram and Google Ads, named on a connector card and not sources of their own. */
export type MarkName = Source | 'facebook' | 'instagram' | 'googleAds';

/** A platform's mark on an app-icon tile. Decorative: the platform's name always sits next to it. */
export function SourceMark({ source, size = TILE }: { source: MarkName; size?: number }) {
  const mark: SourceMarkShape | null =
    source in SOURCE_MARKS ? SOURCE_MARKS[source as keyof typeof SOURCE_MARKS] : null;
  const style = {
    width: size,
    height: size,
    borderRadius: size * 0.27,
    background: mark?.bg ?? (source === 'csv' ? '#E6E5FF' : '#292B6F'),
    color: mark?.fg ?? (source === 'csv' ? '#292B6F' : '#FFFEFF'),
  };
  return (
    <span
      aria-hidden="true"
      style={style}
      className="inline-grid flex-none place-items-center overflow-hidden shadow-[inset_0_0_0_1px_rgb(41_43_111/0.14)]"
    >
      {mark ? (
        <svg
          viewBox={mark.box ?? `0 0 ${mark.vb ?? 24} ${mark.vb ?? 24}`}
          style={{ width: `${mark.size ?? 58}%`, height: `${mark.size ?? 58}%` }}
          aria-hidden="true"
        >
          {mark.layers ? (
            mark.layers.map((layer) => (
              <path
                key={layer.fill}
                d={layer.d}
                fill={layer.fill}
                stroke={layer.stroke}
                strokeWidth={layer.stroke ? 0.9 : undefined}
                strokeLinejoin="round"
                transform={
                  layer.dx || layer.dy ? `translate(${layer.dx ?? 0} ${layer.dy ?? 0})` : undefined
                }
              />
            ))
          ) : (
            <path d={mark.d} fill="currentColor" />
          )}
        </svg>
      ) : (
        <Icon name={source === 'csv' ? 'upload' : 'globe'} size="sm" className="size-[56%]" />
      )}
    </span>
  );
}

/** Platform mark and name, as the Source column and the drawer show it. */
export function SourceBadge({ source, label }: { source: Source; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <SourceMark source={source === 'google' ? 'googleAds' : source} />
      {label}
    </span>
  );
}
