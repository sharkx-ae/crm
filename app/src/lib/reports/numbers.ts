import { t } from '../i18n/index.ts';
import type { PeriodChange } from './dimensions.ts';

// The Reports numbers as the web's Reports page prints them (format.number, format.percent, format.duration), so a
// figure on the phone reads the same as on the web. English only for now (Arabic and French are M6).
const numberFmt = new Intl.NumberFormat('en');
const percentFmt = new Intl.NumberFormat('en', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** What an unknown figure shows: a dash, never 0. */
export const DASH = '\u2014';

export const count = (n: number): string => numberFmt.format(n);

/** "25.0%", or a dash when there is nothing to divide (a rate with no leads is not 0%). */
export const rate = (r: number | null | undefined): string =>
  typeof r === 'number' && Number.isFinite(r) ? percentFmt.format(r) : DASH;

/** "<1 min", "12 min", "2 h", "1 h 5 min", or a dash. Same rule as the web's response time. */
export function minutes(m: number | null | undefined): string {
  if (typeof m !== 'number' || !Number.isFinite(m) || m < 0) return DASH;
  if (m < 1) return t('reports.underMinute');
  const total = Math.round(m);
  if (total < 60) return t('reports.duration.min', { n: total });
  const h = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0
    ? t('reports.duration.h', { n: h })
    : t('reports.duration.hMin', { h, m: rest });
}

/** The change against the period before, as a sentence ("+12.0% vs previous 30 days"). Never colour alone. */
export function changeText(c: PeriodChange, days: number): string {
  if (c.kind === 'none') return t('reports.vsPrevious.none');
  if (c.kind === 'same') {
    return days === 1 ? t('reports.vsPrevious.sameOne') : t('reports.vsPrevious.same', { days });
  }
  const pct = `${c.kind === 'up' ? '+' : '\u2212'}${percentFmt.format(c.ratio)}`;
  return days === 1
    ? t('reports.vsPrevious.changeOne', { pct })
    : t('reports.vsPrevious.change', { pct, days });
}

/** How a screen reader says the change: the direction in words as well as the sign. */
export function changeSpoken(c: PeriodChange, days: number): string {
  if (c.kind === 'up') return `${t('reports.vsPrevious.up')}. ${changeText(c, days)}`;
  if (c.kind === 'down') return `${t('reports.vsPrevious.down')}. ${changeText(c, days)}`;
  return changeText(c, days);
}

/** The change on a breakdown card, short: "+18.0%", "\u221211.0%", "Same", or a dash when nothing was there before. */
export function changeShort(c: PeriodChange): string {
  if (c.kind === 'none') return DASH;
  if (c.kind === 'same') return t('reports.vsPrevious.sameShort');
  return `${c.kind === 'up' ? '+' : '\u2212'}${percentFmt.format(c.ratio)}`;
}
