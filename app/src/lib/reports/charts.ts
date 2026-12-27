import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { plainDay } from '../format/overview-days.ts';
import { t } from '../i18n/index.ts';
import { count } from './numbers.ts';

// The numbers behind the Reports charts, as plain data: what is drawn, the sentence a screen reader gets instead of the
// picture, and the rows of "Show as table". The sentences are the web's (reports.breakdown.*).

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export type DayPoint = { date: string; label: string; count: number; previous: number | null };

/** One point per day; the period before is only drawn when it had leads (the web's rule). */
export function dayPoints(data: ReportsBreakdown): DayPoint[] {
  const hasPrevious = data.previous.leads > 0;
  return data.perDay.map((d, i) => ({
    date: d.date,
    label: plainDay(d.date),
    count: d.count,
    previous: hasPrevious ? (data.previousPerDay[i] ?? 0) : null,
  }));
}

/** The first largest value above zero, or null when every value is 0. */
export function peakIndex(values: readonly number[]): number | null {
  let best: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? 0;
    if (v > 0 && (best === null || v > (values[best] ?? 0))) best = i;
  }
  return best;
}

export const hourLabel = (h: number): string => `${String(h).padStart(2, '0')}:00`;
export const weekdayLabel = (i: number): string =>
  t(`reports.weekday.days.${WEEKDAYS[i] ?? 'mon'}`);

const leadsWord = (n: number) =>
  n === 1 ? t('reports.leadsOne') : t('reports.leadsOther', { n: count(n) });

/** "184 leads in this period, about 6 a day. Best day: 27 Nov, 12 leads." */
export function perDaySummary(points: readonly DayPoint[]): string {
  const total = points.reduce((s, p) => s + p.count, 0);
  const perDay = points.length === 0 ? 0 : Math.round(total / points.length);
  const peak = peakIndex(points.map((p) => p.count));
  const head = t('reports.perDay.summary', { leads: leadsWord(total), perDay: count(perDay) });
  const best = peak === null ? null : points[peak];
  return best
    ? `${head} ${t('reports.perDay.peak', { day: best.label, leads: leadsWord(best.count) })}`
    : head;
}

/** "Busiest hour: 09:00, 24 leads." or an empty sentence. */
export function hoursSummary(byHour: readonly number[]): string {
  const peak = peakIndex(byHour);
  return peak === null
    ? t('reports.hours.none')
    : t('reports.hours.summary', { hour: hourLabel(peak), leads: leadsWord(byHour[peak] ?? 0) });
}

export function weekdaySummary(byWeekday: readonly number[]): string {
  const peak = peakIndex(byWeekday);
  return peak === null
    ? t('reports.weekday.none')
    : t('reports.weekday.summary', {
        day: weekdayLabel(peak),
        leads: leadsWord(byWeekday[peak] ?? 0),
      });
}

/** The status funnel: the four statuses in order, with each one's share of all leads (whole percent). */
export type FunnelPart = {
  key: 'new' | 'mql' | 'sql' | 'not_qualified';
  count: number;
  share: number;
};
export function funnelParts(totals: ReportsBreakdown['totals']): FunnelPart[] {
  const parts = [
    { key: 'new', count: totals.new },
    { key: 'mql', count: totals.mql },
    { key: 'sql', count: totals.sql },
    { key: 'not_qualified', count: totals.notQualified },
  ] as const;
  return parts.map((p) => ({
    ...p,
    share: totals.leads === 0 ? 0 : Math.round((p.count / totals.leads) * 100),
  }));
}

export const RESPONSE_BUCKETS = ['fast', 'quick', 'slow', 'late'] as const;
