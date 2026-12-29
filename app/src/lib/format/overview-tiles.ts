import type { Kpi } from '../../components/ui/kpi-tile.tsx';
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

/** A first reply in whole words, for a screen reader: "22 minutes". */
const minutesSpoken = (v: number | null) => {
  if (v === null) return t('overview.noValue');
  const m = Math.round(v);
  if (m < 1) return t('overview.spoken.underMinute');
  const minutes = (n: number) =>
    n === 1 ? t('overview.spoken.minuteOne') : t('overview.spoken.minutes', { n });
  if (m < 60) return minutes(m);
  const h = Math.floor(m / 60);
  const hours = h === 1 ? t('overview.spoken.hourOne') : t('overview.spoken.hours', { n: h });
  return m % 60 === 0 ? hours : `${hours} ${minutes(m % 60)}`;
};

type TileKey = 'leads30' | 'newToday' | 'firstReply' | 'mqlRate' | 'sqlRate' | 'waiting';

/**
 * The overview numbers as tiles, six at most (brand), in the web's order: Leads, New today, First reply, MQL rate, SQL
 * rate, then To review for a client user. Each has a short title; a screen reader hears the full name (M24 S3).
 */
export function overviewTiles(data: OverviewResponse): Kpi[] {
  const k = data.kpis;
  const tile = (key: TileKey, value: string, said: string = value, accent = false): Kpi => ({
    key,
    label: t(`overview.kpi.${key}`),
    value,
    spoken: `${t(`overview.kpiName.${key}`)}: ${said}`,
    accent,
  });
  const list = [
    tile('leads30', String(k.leads30)),
    tile('newToday', String(k.newToday)),
    tile('firstReply', minutesLabel(k.medianFirstReplyMin), minutesSpoken(k.medianFirstReplyMin)),
    tile('mqlRate', percent(k.mqlRate)),
    tile('sqlRate', percent(k.sqlRate)),
  ];
  if (data.view === 'client') {
    const { waiting } = data.kpis;
    list.push(tile('waiting', String(waiting), String(waiting), waiting > 0));
  }
  return list;
}
