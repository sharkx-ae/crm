import type { OverviewResponse } from '../../contracts/reports.ts';

// Leads per day (M10 S5): the sentence a screen reader gets instead of 30 bars, and the best day. Same rules as the
// web's Overview.
type Day = OverviewResponse['perDay'][number];

export type DayStats = {
  total: number;
  /** Whole leads a day, rounded. */
  perDay: number;
  /** The best day (the earliest one on a tie), or null when every day is 0. */
  best: Day | null;
};

export function dayStats(days: readonly Day[]): DayStats {
  const total = days.reduce((sum, d) => sum + d.count, 0);
  let best: Day | null = null;
  for (const d of days) if (d.count > 0 && (!best || d.count > best.count)) best = d;
  return { total, perDay: days.length === 0 ? 0 : Math.round(total / days.length), best };
}

/** "25 Nov" for a `YYYY-MM-DD` calendar day, whatever the phone's zone (it is the project's own calendar day). */
export function plainDay(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
}
