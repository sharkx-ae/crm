import type { Colors } from '../../theme/theme.ts';

// Ported from web/src/lib/design/avatar.ts so a contact has the same letters and the same colour on web and on the
// phone (M10 S3). Only palette colours. The third colour is the theme's highlight: Rose in Dark, Indigo in Light,
// because Rose is never put on a light panel (M24 S1). The letters are Deep Void, and White on Indigo.

/** First letters of the first two words ("Nova Skin" → "NS"); one word gives one letter, nothing gives "?". */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((word) => Array.from(word).find((ch) => /[\p{L}\p{N}]/u.test(ch)))
    .filter((ch): ch is string => ch !== undefined)
    .slice(0, 2);
  return letters.length === 0 ? '?' : letters.join('').toLocaleUpperCase();
}

/** The circle of a chat contact and its letters: always the same one for the same id (Blue, Violet or the highlight). */
export function personColor(id: string, colors: Colors): { fill: string; ink: string } {
  let sum = 0;
  for (const ch of id) sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  const looks = [
    { fill: colors.yan.blue, ink: colors.onAccent },
    { fill: colors.yan.violet, ink: colors.onAccent },
    { fill: colors.accent, ink: colors.onFill },
  ];
  return looks[sum % looks.length] as { fill: string; ink: string };
}
