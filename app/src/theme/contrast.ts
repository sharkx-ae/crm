// WCAG 2.x contrast for the token tests (copy of web/src/lib/design/contrast.ts: the apps stay independent). Opaque colours only:
// translucent one (a glass border) is composited over its background first with `over`.

export type Rgb = readonly [number, number, number];

/** #rrggbb or rgb(r g b / a) → [r, g, b, a]. Throws on anything else, so a typo in a token fails loudly. */
export function parseColor(value: string): readonly [number, number, number, number] {
  const v = value.trim().toLowerCase();
  const hex = v.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/);
  if (hex) {
    const n = Number.parseInt(hex[1] as string, 16);
    const a = hex[2] ? Number.parseInt(hex[2], 16) / 255 : 1;
    return [n >> 16, (n >> 8) & 255, n & 255, a];
  }
  const fn = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/);
  if (fn)
    return [Number(fn[1]), Number(fn[2]), Number(fn[3]), fn[4] === undefined ? 1 : Number(fn[4])];
  throw new Error(`not a colour: ${value}`);
}

/** `fg` (possibly translucent) painted over the opaque `bg`. */
export function over(fg: string, bg: string): Rgb {
  const [r, g, b, a] = parseColor(fg);
  const [br, bgG, bb] = parseColor(bg);
  return [
    Math.round(r * a + br * (1 - a)),
    Math.round(g * a + bgG * (1 - a)),
    Math.round(b * a + bb * (1 - a)),
  ];
}

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The contrast ratio of two colours, 1 to 21. A translucent `fg` is composited over `bg` first. */
export function contrast(fg: string, bg: string): number {
  const a = luminance(over(fg, bg));
  const [r, g, b] = parseColor(bg);
  const c = luminance([r, g, b]);
  const [hi, lo] = a > c ? [a, c] : [c, a];
  return (hi + 0.05) / (lo + 0.05);
}
