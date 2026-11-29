import type { WaChatMessage } from '../../contracts/whatsapp.ts';

export type DayGroup = {
  /** Calendar day key in the project zone: `YYYY-MM-DD`. */
  dayKey: string;
  /** ISO of the first message in the group (for dayLabel / date). */
  sampleTs: string;
  messages: WaChatMessage[];
};

/**
 * Groups ascending messages by calendar day in the project IANA zone.
 * Key via `en-CA` so the day is stable across locales (plan §8.4).
 */
export function groupByDay(messages: readonly WaChatMessage[], timeZone: string): DayGroup[] {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const groups: DayGroup[] = [];
  for (const message of messages) {
    const dayKey = fmt.format(new Date(message.ts));
    const last = groups.at(-1);
    if (last && last.dayKey === dayKey) {
      last.messages.push(message);
    } else {
      groups.push({ dayKey, sampleTs: message.ts, messages: [message] });
    }
  }
  return groups;
}

/** True when `iso` falls in a different calendar year than `now` in the project zone. */
export function isOutsideCurrentYear(
  iso: string,
  timeZone: string,
  now: Date = new Date(),
): boolean {
  const yearFmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric' });
  return yearFmt.format(new Date(iso)) !== yearFmt.format(now);
}
