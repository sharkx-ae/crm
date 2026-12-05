import type { BusinessHoursDay } from '../../contracts/projects.ts';

// Business minutes (F12 D2). Closed on arrival: the N minutes start at the next opening.
// Open: count N minutes of open time, pausing at close and resuming at the next open.
// The result is an absolute instant. A later edit to the hours does not move a job already queued.

const DAY_MS = 86_400_000;
const PARTS = ['year', 'month', 'day', 'hour', 'minute', 'second'] as const;

/** Wall-clock fields of `at` in `timeZone`, stored as if those fields were UTC. */
function wallMs(at: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(at)) {
    if ((PARTS as readonly string[]).includes(part.type)) p[part.type] = Number(part.value);
  }
  return (
    Date.UTC(
      p.year ?? 0,
      (p.month ?? 1) - 1,
      p.day ?? 1,
      p.hour ?? 0,
      p.minute ?? 0,
      p.second ?? 0,
    ) + at.getMilliseconds()
  );
}

/** The real instant at which the wall clock in `timeZone` reads `ms` (a second pass settles DST). */
function wallToUtc(ms: number, timeZone: string): Date {
  let out = ms - (wallMs(new Date(ms), timeZone) - ms);
  out = ms - (wallMs(new Date(out), timeZone) - out);
  return new Date(out);
}

const hhmmMs = (value: string): number => {
  const [h = 0, m = 0] = value.split(':').map(Number);
  return (h * 60 + m) * 60_000;
};

const isoDay = (ms: number): number => {
  const utc = new Date(ms).getUTCDay();
  return utc === 0 ? 7 : utc;
};

/**
 * When `minutes` of open time, counted from `now`, have elapsed.
 * `hours` is the seven weekday windows (1 = Monday … 7 = Sunday). `to` is the close, not itself open.
 */
export function nextFireAt(
  now: Date,
  minutes: number,
  hours: readonly BusinessHoursDay[],
  zone: string,
): Date {
  const byDay = new Map(hours.map((d) => [d.day, d]));
  let cursor = wallMs(now, zone);
  let left = minutes * 60_000;

  for (let step = 0; left > 0 && step < 400; step++) {
    const dayStart = cursor - (cursor % DAY_MS);
    const msOfDay = cursor - dayStart;
    const spec = byDay.get(isoDay(cursor));
    const from = spec?.open ? hhmmMs(spec.from) : 0;
    const to = spec?.open ? hhmmMs(spec.to) : 0;
    if (spec?.open && msOfDay < from) {
      cursor = dayStart + from;
      continue;
    }
    if (spec?.open && msOfDay < to) {
      const room = to - msOfDay;
      if (left <= room) {
        cursor += left;
        left = 0;
        break;
      }
      left -= room;
      cursor = dayStart + to;
      continue;
    }
    cursor = dayStart + DAY_MS;
  }

  if (left > 0) throw new Error('no open hours');
  return wallToUtc(cursor, zone);
}

/** The first instant at or after `now` that sits inside an open window. `to` is the close, not itself open. */
export function nextOpening(now: Date, hours: readonly BusinessHoursDay[], zone: string): Date {
  const byDay = new Map(hours.map((d) => [d.day, d]));
  let cursor = wallMs(now, zone);
  for (let step = 0; step < 400; step++) {
    const dayStart = cursor - (cursor % DAY_MS);
    const msOfDay = cursor - dayStart;
    const spec = byDay.get(isoDay(cursor));
    const from = spec?.open ? hhmmMs(spec.from) : 0;
    const to = spec?.open ? hhmmMs(spec.to) : 0;
    if (spec?.open && msOfDay < from) {
      cursor = dayStart + from;
      continue;
    }
    if (spec?.open && msOfDay < to) return wallToUtc(cursor, zone);
    cursor = dayStart + DAY_MS;
  }
  throw new Error('no open hours');
}
