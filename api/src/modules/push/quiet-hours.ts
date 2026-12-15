const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h as number) * 60 + (m as number);
};

/** The local clock time (minutes since midnight) in an IANA zone; an unknown zone falls back to UTC. */
export function minutesIn(timeZone: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return (get('hour') % 24) * 60 + get('minute');
  } catch {
    return at.getUTCHours() * 60 + at.getUTCMinutes();
  }
}

/**
 * Is `at` inside the person's quiet hours? The window is wall-clock in their own zone and may cross midnight
 * (22:00 to 07:00). Start is inclusive, end exclusive. No window means never quiet.
 */
export function inQuietHours(
  prefs: { quietStart: string | null; quietEnd: string | null; timezone: string },
  at: Date,
): boolean {
  if (!prefs.quietStart || !prefs.quietEnd) return false;
  const start = toMinutes(prefs.quietStart);
  const end = toMinutes(prefs.quietEnd);
  if (start === end) return false;
  const now = minutesIn(prefs.timezone, at);
  return start < end ? now >= start && now < end : now >= start || now < end;
}
