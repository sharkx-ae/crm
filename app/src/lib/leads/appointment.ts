// The appointment is stored as a UTC instant and shown in the CLIENT PROJECT's time zone, as the web does, so the phone
// and the portal never disagree about the hour (M10 S9).
export function appointmentLabel(iso: string | null, timeZone: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-GB', options).format(d); // a zone this engine does not know
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * What the clock in `timeZone` reads at `iso`, as "2026-12-01T09:30" (the web's lib/wall-clock.ts): what the edit form
 * starts from and sends back (M24 S8). A zone this engine does not know falls back to the phone's own, as above.
 */
export function wallClock(iso: string, timeZone: string): string {
  const options: Intl.DateTimeFormatOptions = {
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  };
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone });
  } catch {
    format = new Intl.DateTimeFormat('en-GB', options);
  }
  const parts = format.formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour') === '24' ? '00' : get('hour'); // some engines write midnight as 24
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/**
 * The instant the api stores for "2026-12-01T09:30" in `timeZone` (its tasks/time.ts, the same two passes). A time the
 * clocks skip, at the change to summer time, is stored as one that reads an hour later.
 */
export function instantOf(local: string, timeZone: string): number {
  const asUtc = Date.parse(`${local}:00Z`);
  const ahead = (ms: number) =>
    Date.parse(`${wallClock(new Date(ms).toISOString(), timeZone)}:00Z`) - ms;
  return asUtc - ahead(asUtc - ahead(asUtc));
}

export const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

export const dayValue = (year: number, month: number, day: number): string =>
  `${year}-${pad(month)}-${pad(day)}`;

/** "1 Dec 2026" for "2026-12-01": a calendar day, so no time zone moves it. */
export const dayText = (day: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

export const monthText = (month: number): string =>
  new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2026, month - 1, 1)),
  );
