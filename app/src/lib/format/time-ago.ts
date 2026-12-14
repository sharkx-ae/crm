import { t } from '../i18n/index.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "Just now", "4 min", "2 h", "Yesterday", "3 d", then a short date. Always short: it sits in a card's corner. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const diff = now.getTime() - then.getTime();
  if (Number.isNaN(diff) || diff < MIN) return t('leads.time.now');
  if (diff < HOUR) return t('leads.time.minutes', { n: Math.floor(diff / MIN) });
  if (diff < DAY) return t('leads.time.hours', { n: Math.floor(diff / HOUR) });
  if (diff < 2 * DAY) return t('leads.time.yesterday');
  if (diff < 14 * DAY) return t('leads.time.days', { n: Math.floor(diff / DAY) });
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
