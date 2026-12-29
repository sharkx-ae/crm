import type { AuditQuery } from '../../contracts/audit.ts';
import type { AuditFilters } from '../data/audit-store.ts';

// The audit filters as the api reads them (M19 S3): the web's rules (web/src/lib/audit-url.ts). A calendar day becomes the
// first and last instant of that day in the zone named above the list. Hermes has no Intl.supportedValuesOf, so a zone is
// tried instead of looked up.
export const AGENCY_ZONE = 'Asia/Dubai';
export const AUDIT_LIMIT = 50;

export function knownZone(timeZone: string | undefined): string {
  if (!timeZone) return AGENCY_ZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return AGENCY_ZONE;
  }
}

/** The chosen client project's zone; with none chosen, or one that is not listed, Dubai. */
export function auditZone(
  projectId: string | undefined,
  projects: readonly { id: string; timezone: string }[],
): string {
  return knownZone(projects.find((p) => p.id === projectId)?.timezone);
}

export const isDay = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

/** Milliseconds to add to a UTC reading of the wall clock in `timeZone` to reach the real instant. */
export function zoneOffsetMs(timeZone: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  // Some engines report midnight as hour 24.
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The UTC instant at which `timeZone` reads the wall-clock time `guess` (given as if it were UTC). */
function wallToUtc(guess: number, timeZone: string): Date {
  const offset = zoneOffsetMs(timeZone, guess);
  const again = zoneOffsetMs(timeZone, guess - offset);
  return new Date(guess - (again === offset ? offset : again));
}

/** Both ends of a calendar day in `timeZone`, included. Null for anything that is not a real day. */
export function dayBounds(day: string, timeZone: string): { from: string; to: string } | null {
  if (!isDay(day)) return null;
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const zone = knownZone(timeZone);
  const at = (h: number, m: number, s: number, ms: number) =>
    wallToUtc(Date.UTC(year, month - 1, date, h, m, s, ms), zone).toISOString();
  return { from: at(0, 0, 0, 0), to: at(23, 59, 59, 999) };
}

export function auditQueryFor(
  filters: AuditFilters,
  timeZone: string,
  cursor?: string,
): Partial<AuditQuery> {
  return {
    userId: filters.userId,
    action: filters.action,
    projectId: filters.projectId,
    from: filters.from ? dayBounds(filters.from, timeZone)?.from : undefined,
    to: filters.to ? dayBounds(filters.to, timeZone)?.to : undefined,
    cursor,
    limit: AUDIT_LIMIT,
  };
}
