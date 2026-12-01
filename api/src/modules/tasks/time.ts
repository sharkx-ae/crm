// Wall-clock time in a client's IANA zone <-> UTC instant. Intl only (no dependency, DST-aware).
const PARTS = ['year', 'month', 'day', 'hour', 'minute', 'second'] as const;

function zoned(ms: number, timeZone: string): number {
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
  for (const part of fmt.formatToParts(new Date(ms))) {
    if ((PARTS as readonly string[]).includes(part.type)) p[part.type] = Number(part.value);
  }
  return Date.UTC(
    p.year ?? 0,
    (p.month ?? 1) - 1,
    p.day ?? 1,
    p.hour ?? 0,
    p.minute ?? 0,
    p.second ?? 0,
  );
}

/** The UTC instant at which the clock in `timeZone` reads `local` ("2026-12-01T09:30"). */
export function localToUtc(local: string, timeZone: string): Date {
  const [d = '', t = ''] = local.split('T');
  const [y = 0, mo = 1, da = 1] = d.split('-').map(Number);
  const [h = 0, mi = 0] = t.split(':').map(Number);
  const asUtc = Date.UTC(y, mo - 1, da, h, mi);
  let ms = asUtc - (zoned(asUtc, timeZone) - asUtc);
  ms = asUtc - (zoned(ms, timeZone) - ms); // a second pass settles a DST boundary
  return new Date(ms);
}

/** What the clock in `timeZone` reads at `at`, as "2026-12-01T09:30". */
export function utcToLocal(at: Date, timeZone: string): string {
  return new Date(zoned(at.getTime(), timeZone)).toISOString().slice(0, 16);
}
