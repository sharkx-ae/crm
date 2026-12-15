import type { OverviewResponse } from '../../contracts/reports.ts';
import { t } from '../i18n/index.ts';

const percent = (v: number | null) =>
  v === null ? t('overview.noValue') : `${Math.round(v * 100)}%`;

export const minutesLabel = (v: number | null) => {
  if (v === null) return t('overview.noValue');
  const m = Math.round(v);
  return m < 60
    ? t('overview.minutes', { n: m })
    : t('overview.hoursMinutes', { h: Math.floor(m / 60), m: m % 60 });
};

/** The overview numbers as tiles: six at most (brand). A client user gets "Waiting for you"; staff the other five. */
export function overviewTiles(
  data: OverviewResponse,
): { key: string; label: string; value: string }[] {
  const k = data.kpis;
  const tiles = [
    { key: 'leads30', label: t('overview.kpi.leads30'), value: String(k.leads30) },
    { key: 'newToday', label: t('overview.kpi.newToday'), value: String(k.newToday) },
    ...(data.view === 'client'
      ? [{ key: 'waiting', label: t('overview.kpi.waiting'), value: String(data.kpis.waiting) }]
      : []),
    { key: 'mqlRate', label: t('overview.kpi.mqlRate'), value: percent(k.mqlRate) },
    { key: 'sqlRate', label: t('overview.kpi.sqlRate'), value: percent(k.sqlRate) },
    {
      key: 'firstReply',
      label: t('overview.kpi.firstReply'),
      value: minutesLabel(k.medianFirstReplyMin),
    },
  ];
  return tiles.slice(0, 6);
}
