import { colors } from '../../theme/theme.ts';

// Ported from web/src/lib/design/avatar.ts so a contact has the same letters and the same colour on web and on the
// phone (M10 S3). Only palette colours; the letters are always Deep Void, which reads on all three.
const PERSON_COLORS = [colors.yan.blue, colors.yan.violet, colors.yan.rose] as const;

/** First letters of the first two words ("Nova Skin" → "NS"); one word gives one letter, nothing gives "?". */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((word) => Array.from(word).find((ch) => /[\p{L}\p{N}]/u.test(ch)))
    .filter((ch): ch is string => ch !== undefined)
    .slice(0, 2);
  return letters.length === 0 ? '?' : letters.join('').toLocaleUpperCase();
}

/** The colour of a chat contact's circle: always the same one for the same id (Blue, Violet or Rose). */
export function personColor(id: string): string {
  let sum = 0;
  for (const ch of id) sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return PERSON_COLORS[sum % PERSON_COLORS.length] ?? colors.yan.blue;
}
