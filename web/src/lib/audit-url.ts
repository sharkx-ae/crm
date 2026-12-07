import { z } from 'zod';
import { auditAction } from '../contracts/audit.ts';

// The audit address stores calendar days. The api compares instants (`from` / `to` inclusive), so the page
// expands each day in the active zone before the call. The cursor is opaque and is never decoded here.

/** Rows with no client, and the date inputs when no client is chosen, use the agency zone. */
export const AGENCY_ZONE = 'Asia/Dubai';
/** One page. The api default is 50; a wide range walks `nextCursor` instead of raising this. */
export const AUDIT_LIMIT = 50;

const IANA = new Set(Intl.supportedValuesOf('timeZone'));

export type AuditFilters = {
  userId: string;
  action: string;
  projectId: string;
  /** `YYYY-MM-DD` in the active zone, or empty. */
  from: string;
  /** `YYYY-MM-DD` in the active zone, or empty. */
  to: string;
  /** Opaque keyset cursor from the previous page. */
  cursor: string;
};

export const EMPTY_AUDIT_FILTERS: AuditFilters = {
  userId: '',
  action: '',
  projectId: '',
  from: '',
  to: '',
  cursor: '',
};

type Raw = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? '';

const isDay = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

const kept = (value: string, ok: boolean) => (ok ? value : '');

/** Reads the address. A value the api would reject is dropped, so a bad link is an unfiltered log. */
export function parseAuditAddress(raw: Raw): AuditFilters {
  const userId = first(raw.userId);
  const action = first(raw.action);
  const projectId = first(raw.projectId);
  const cursor = first(raw.cursor);
  return {
    userId: kept(userId, z.uuid().safeParse(userId).success),
    action: kept(action, auditAction.safeParse(action).success),
    projectId: kept(projectId, z.uuid().safeParse(projectId).success),
    from: kept(first(raw.from), isDay(first(raw.from))),
    to: kept(first(raw.to), isDay(first(raw.to))),
    cursor: kept(cursor, cursor.length > 0 && cursor.length <= 200),
  };
}

const FILTER_KEYS = ['userId', 'action', 'projectId', 'from', 'to'] as const;

/**
 * The query string for `current` with `change` applied. Changing a filter drops the cursor, because the
 * next page was cut from a different set. Passing `cursor` explicitly moves to that page.
 */
export function auditSearch(current: AuditFilters, change: Partial<AuditFilters> = {}): string {
  const resets = FILTER_KEYS.some((key) => key in change && change[key] !== current[key]);
  const next: AuditFilters = {
    ...current,
    ...change,
    cursor: 'cursor' in change ? (change.cursor ?? '') : resets ? '' : current.cursor,
  };
  const params = new URLSearchParams();
  if (next.userId) params.set('userId', next.userId);
  if (next.action) params.set('action', next.action);
  if (next.projectId) params.set('projectId', next.projectId);
  if (next.from) params.set('from', next.from);
  if (next.to) params.set('to', next.to);
  if (next.cursor) params.set('cursor', next.cursor);
  const search = params.toString();
  return search ? `?${search}` : '';
}

type Wall = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

/** Wall-clock parts of an instant in a zone. Some engines report midnight as hour 24. */
function wall(instant: Date, timeZone: string): Wall {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const part: Record<string, string> = {};
  for (const piece of formatted) if (piece.type !== 'literal') part[piece.type] = piece.value;
  return {
    year: Number(part.year),
    month: Number(part.month),
    day: Number(part.day),
    hour: part.hour === '24' ? 0 : Number(part.hour),
    minute: Number(part.minute),
    second: Number(part.second),
  };
}

/** Milliseconds to add to a UTC reading of the wall clock to reach the real instant. */
function zoneOffsetMs(timeZone: string, utcMs: number): number {
  const at = wall(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The UTC instant at which `timeZone` reads the given wall-clock time. */
function wallToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const offset = zoneOffsetMs(timeZone, guess);
  const corrected = guess - offset;
  const again = zoneOffsetMs(timeZone, corrected);
  return new Date(guess - (again === offset ? offset : again));
}

function zoneOf(timeZone: string): string {
  return IANA.has(timeZone) ? timeZone : AGENCY_ZONE;
}

/** Inclusive start and end of a calendar day in `timeZone`, as ISO instants. */
function dayBounds(day: string, timeZone: string): { from: string; to: string } | null {
  if (!isDay(day)) return null;
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const zone = zoneOf(timeZone);
  const from = wallToUtc(year, month, date, 0, 0, 0, 0, zone);
  const to = wallToUtc(year, month, date, 23, 59, 59, 999, zone);
  return { from: from.toISOString(), to: to.toISOString() };
}

/**
 * Query for `GET /audit`. Days become inclusive instants in `timeZone`. A `from` after `to` is sent as-is:
 * the api then returns an empty page. `limit` is always one page.
 */
export function auditApiParams(filters: AuditFilters, timeZone: string): URLSearchParams {
  const zone = zoneOf(timeZone);
  const params = new URLSearchParams();
  if (filters.userId) params.set('userId', filters.userId);
  if (filters.action) params.set('action', filters.action);
  if (filters.projectId) params.set('projectId', filters.projectId);
  const from = filters.from ? dayBounds(filters.from, zone) : null;
  const to = filters.to ? dayBounds(filters.to, zone) : null;
  if (from) params.set('from', from.from);
  if (to) params.set('to', to.to);
  if (filters.cursor) params.set('cursor', filters.cursor);
  params.set('limit', String(AUDIT_LIMIT));
  return params;
}

/**
 * The instant the date-filter caption should name. A chosen day, not "now": Africa/Casablanca is GMT+1 on
 * 4 Feb 2026 and WET on 2 Dec 2026, so labelling "now" would describe a different offset than the filter.
 * Noon of that day stays clear of a midnight clock change. No day chosen: `now`.
 */
export function auditZoneInstant(
  filters: Pick<AuditFilters, 'from' | 'to'>,
  timeZone: string,
  now: Date = new Date(),
): Date {
  const day = filters.from || filters.to;
  if (!day) return now;
  const bounds = dayBounds(day, zoneOf(timeZone));
  if (!bounds) return now;
  const start = new Date(bounds.from).getTime();
  const end = new Date(bounds.to).getTime();
  return new Date(start + Math.floor((end - start) / 2));
}

/** The zone the date inputs and a row's clock use. An unknown client, or a bad zone, is Dubai. */
export function auditZone(
  projectId: string,
  projects: readonly { id: string; timezone: string }[],
): string {
  if (!projectId) return AGENCY_ZONE;
  const timezone = projects.find((project) => project.id === projectId)?.timezone;
  return timezone && IANA.has(timezone) ? timezone : AGENCY_ZONE;
}
