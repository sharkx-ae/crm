// Pure helpers behind Avatar and the project switcher.

// Project colours are YAN palette colours only, cycled by position: Blue, Violet, Rose, Mist, Indigo.
export const PROJECT_COLORS = ['#5B6CFF', '#A07CF8', '#F287B7', '#E6E5FF', '#292B6F'] as const;

/**
 * Clients created before the rebrand were stored with a SHARKX colour. They are shown as the palette colour in the same
 * position (red → Blue, black → Violet, ...), so nothing has to change in the database.
 */
const LEGACY: Record<string, string> = {
  '#e70101': PROJECT_COLORS[0],
  '#1c0f0f': PROJECT_COLORS[1],
  '#776f6f': PROJECT_COLORS[2],
  '#f16767': PROJECT_COLORS[3],
  '#a49f9f': PROJECT_COLORS[4],
};
export const displayColor = (hex: string): string => LEGACY[hex.toLowerCase()] ?? hex;

/** Deep Void and Pure White: the two label colours (INK keeps its old name; it is the dark one). */
export const INK = '#07081F';
export const WHITE = '#FFFEFF';

/** First letters of the first two words ("Nova Skin" → "NS"); one word gives one letter. */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((word) => Array.from(word).find((ch) => /[\p{L}\p{N}]/u.test(ch)))
    .filter((ch): ch is string => ch !== undefined)
    .slice(0, 2);
  return letters.length === 0 ? '?' : letters.join('').toLocaleUpperCase();
}

const channel = (v: number): number => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number => {
  const n = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/** Text colour for a square filled with `hex`: Deep Void or white, whichever reads better (white on Rose or Blue fails AA). */
export function onColor(hex: string): typeof INK | typeof WHITE {
  return contrast(hex, WHITE) >= contrast(hex, INK) ? WHITE : INK;
}

const PERSON_COLORS = PROJECT_COLORS.slice(0, 3); // Blue, Violet, Rose: Mist and Indigo vanish on a selected row

/** The colour of a chat contact's circle: always the same one for the same id. */
export function personColor(id: string): string {
  let sum = 0;
  for (const ch of id) sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return PERSON_COLORS[sum % PERSON_COLORS.length] ?? PROJECT_COLORS[0];
}

/** The colour for the nth client, cycling through the brand tokens. */
export const projectColor = (index: number): string =>
  PROJECT_COLORS[
    ((index % PROJECT_COLORS.length) + PROJECT_COLORS.length) % PROJECT_COLORS.length
  ] ?? PROJECT_COLORS[0];
