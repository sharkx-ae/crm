import type { IconName } from '../../components/ui/icon.tsx';
import type { OverviewResponse } from '../../contracts/reports.ts';
import { t } from '../i18n/index.ts';

const percent = (v: number | null) =>
  v === null ? t('overview.noValue') : `${Math.round(v * 100)}%`;

export const minutesLabel = (v: number | null) => {
  if (v === null) return t('overview.noValue');
  const m = Math.round(v);
  if (m < 1) return t('overview.underMinute');
  return m < 60
    ? t('overview.minutes', { n: m })
    : t('overview.hoursMinutes', { h: Math.floor(m / 60), m: m % 60 });
};

/** The three colours of a tile's top line, taking turns (M10 S5): blue, violet, rose. */
export const TILE_LINES = ['blue', 'violet', 'rose'] as const;
export type TileLine = (typeof TILE_LINES)[number];

export type Tile = {
  key: string;
  label: string;
  value: string;
  icon: IconName;
  line: TileLine;
  /** The number in the accent colour: leads waiting for review. */
  accent: boolean;
};

/**
 * The overview numbers as tiles, six at most (brand), in the web's order: Leads, New today, Median first reply, MQL
 * rate, SQL rate, then Waiting for review for a client user. Each has a small icon and a 3 pt top line in blue, violet or
 * rose, taking turns.
 */
export function overviewTiles(data: OverviewResponse): Tile[] {
  const k = data.kpis;
  const waiting = data.view === 'client' ? data.kpis.waiting : 0;
  const list: Omit<Tile, 'line'>[] = [
    {
      key: 'leads30',
      label: t('overview.kpi.leads30'),
      value: String(k.leads30),
      icon: 'leads',
      accent: false,
    },
    {
      key: 'newToday',
      label: t('overview.kpi.newToday'),
      value: String(k.newToday),
      icon: 'plus',
      accent: false,
    },
    {
      key: 'firstReply',
      label: t('overview.kpi.firstReply'),
      value: minutesLabel(k.medianFirstReplyMin),
      icon: 'clock',
      accent: false,
    },
    {
      key: 'mqlRate',
      label: t('overview.kpi.mqlRate'),
      value: percent(k.mqlRate),
      icon: 'filter',
      accent: false,
    },
    {
      key: 'sqlRate',
      label: t('overview.kpi.sqlRate'),
      value: percent(k.sqlRate),
      icon: 'check',
      accent: false,
    },
    ...(data.view === 'client'
      ? [
          {
            key: 'waiting',
            label: t('overview.kpi.waiting'),
            value: String(waiting),
            icon: 'info' as const,
            accent: waiting > 0,
          },
        ]
      : []),
  ];
  return list
    .slice(0, 6)
    .map((tile, i) => ({ ...tile, line: TILE_LINES[i % TILE_LINES.length] ?? 'blue' }));
}
