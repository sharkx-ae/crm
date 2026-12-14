export type ReceivedPreset = 'all' | 'last7' | 'last30';

const pad = (n: number) => String(n).padStart(2, '0');

/** A calendar day, `YYYY-MM-DD`, in the client project's own time zone: the api reads `from` and `to` that way. */
export function dayIn(timeZone: string, at: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const day = `${get('year')}-${get('month')}-${get('day')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  } catch {
    // A zone this engine does not know: fall through to the phone's own calendar day.
  }
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** The api's `from` / `to` pair for a preset (both inclusive; absent for "all time"). */
export function receivedRange(
  preset: ReceivedPreset,
  timeZone: string,
  now: Date = new Date(),
): { from?: string; to?: string } {
  if (preset === 'all') return {};
  const back = preset === 'last7' ? 6 : 29; // today counts as a day
  const from = dayIn(timeZone, new Date(now.getTime() - back * 86_400_000));
  return { from, to: dayIn(timeZone, now) };
}
