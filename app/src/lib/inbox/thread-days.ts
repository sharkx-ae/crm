import type { WaChatMessage } from '../../contracts/whatsapp.ts';

// Day separators and times in a chat (M10 S3), in the CLIENT PROJECT's time zone, as the web does: a phone in another
// zone must not show a different day or time than the web portal for the same message.
const dayFmts = new Map<string, Intl.DateTimeFormat>();
const dayKeyFmt = (timeZone: string) => {
  let f = dayFmts.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFmts.set(timeZone, f);
  }
  return f;
};

/** `YYYY-MM-DD` of an instant in the zone. A zone the engine does not know falls back to the phone's own day. */
export function dayKeyIn(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return dayKeyFmt(timeZone).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** "09:05" in the zone, 24 hours, as the web shows it. */
export function clockIn(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
}

const dayNumber = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000);
};

/** "Today", "Yesterday", else "15 Jun", and "15 Jun 2025" in another year (the web's dayLabel). */
export function dayLabel(
  iso: string,
  timeZone: string,
  words: { today: string; yesterday: string },
  now: Date = new Date(),
): string {
  const key = dayKeyIn(iso, timeZone);
  if (!key) return '';
  const today = dayKeyIn(now.toISOString(), timeZone);
  const diff = dayNumber(today) - dayNumber(key);
  if (diff === 0) return words.today;
  if (diff === 1) return words.yesterday;
  const d = new Date(`${key}T12:00:00Z`);
  const sameYear = key.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export type ThreadItem =
  | { kind: 'message'; id: string; message: WaChatMessage }
  | { kind: 'day'; id: string; label: string };

/**
 * The thread's rows for an inverted list (newest first): after the oldest message of each day comes that day's
 * separator, which shows above it on screen. `label` is given by the caller so the words stay in the catalog.
 */
export function withDaySeparators(
  newestFirst: readonly WaChatMessage[],
  timeZone: string,
  label: (iso: string) => string,
): ThreadItem[] {
  const items: ThreadItem[] = [];
  newestFirst.forEach((message, i) => {
    items.push({ kind: 'message', id: message.id, message });
    const day = dayKeyIn(message.ts, timeZone);
    const older = newestFirst[i + 1];
    if (!older || dayKeyIn(older.ts, timeZone) !== day) {
      items.push({ kind: 'day', id: `day-${day}`, label: label(message.ts) });
    }
  });
  return items;
}
