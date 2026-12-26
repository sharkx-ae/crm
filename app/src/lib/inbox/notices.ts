import type { InboxNumber } from '../../contracts/inbox.ts';
import { numberName } from './numbers.ts';

// What the Inbox says about the WhatsApp numbers, from data it already has (M10 S3). The rules follow
// web/src/components/inbox/sync-bar.tsx and inbox-banners.tsx; the words come in through `words`, from the catalog.
export const MAX_SHOWN = 3;

type Importing = { id: string; name: string; pct: number };

/** Numbers importing their history right now. At 100% the import is done even if the state has not flipped yet. */
export function importing(numbers: readonly InboxNumber[]): Importing[] {
  return numbers
    .filter((n) => n.syncState === 'syncing' && n.syncPct < 100)
    .map((n) => ({
      id: n.id,
      name: numberName(n),
      pct: Math.max(0, Math.min(100, Math.round(n.syncPct))),
    }));
}

export type NoticeWords = {
  missed: (number: string) => string;
  declined: (number: string) => string;
  /** "Name: reason", the reason being the number's health reason, or its health when there is none. */
  unhealthy: (number: string, n: InboxNumber) => string;
  more: (n: number) => string;
};

/** The lines of the one notice above the list: numbers that missed the import, declined it, or are not healthy. */
export function attentionLines(
  numbers: readonly InboxNumber[],
  words: NoticeWords,
): { lines: string[]; overflow: number } {
  const missed = numbers.filter((n) => n.syncState === 'missed');
  const declined = numbers.filter((n) => n.syncState === 'declined');
  const unhealthy = numbers.filter((n) => n.health !== 'connected');
  const lines: string[] = [];
  for (const n of missed.slice(0, MAX_SHOWN)) lines.push(words.missed(numberName(n)));
  for (const n of declined.slice(0, MAX_SHOWN)) lines.push(words.declined(numberName(n)));
  for (const n of unhealthy.slice(0, MAX_SHOWN)) {
    const line = words.unhealthy(numberName(n), n);
    if (!lines.includes(line)) lines.push(line);
  }
  const total = missed.length + declined.length + unhealthy.length;
  return {
    lines: lines.slice(0, MAX_SHOWN),
    overflow: Math.max(0, total - MAX_SHOWN),
  };
}
