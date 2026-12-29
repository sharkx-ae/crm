import { readFileSync } from 'node:fs';

// How wide a text is in one of the app's own fonts, read from the bundled TTF (its cmap and hmtx tables), so a test can
// say "this title fits" without a phone. No kerning, so the real text is the same width or a little narrower.
export function fontWidth(file: string): (text: string, fontSize: number) => number {
  const font = readFileSync(file);
  const tables = new Map<string, number>();
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    tables.set(font.toString('latin1', at, at + 4), font.readUInt32BE(at + 8));
  }
  const table = (name: string) => {
    const at = tables.get(name);
    if (at === undefined) throw new Error(`no ${name} table in ${file}`);
    return at;
  };
  const unitsPerEm = font.readUInt16BE(table('head') + 18);
  const widths = font.readUInt16BE(table('hhea') + 34);
  const advance = (glyph: number) =>
    font.readUInt16BE(table('hmtx') + 4 * Math.min(glyph, widths - 1));

  // The Unicode table of format 4: segments of characters, each with its way to the glyph.
  const cmap = table('cmap');
  let sub: number | undefined;
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4);
    if (font.readUInt16BE(at) === 4) sub = at;
  }
  if (sub === undefined) throw new Error(`no format 4 cmap in ${file}`);
  const segments = font.readUInt16BE(sub + 6) / 2;
  const ends = sub + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  const glyphOf = (code: number) => {
    for (let i = 0; i < segments; i++) {
      if (code > font.readUInt16BE(ends + i * 2)) continue;
      const start = font.readUInt16BE(starts + i * 2);
      if (code < start) return 0;
      const delta = font.readUInt16BE(deltas + i * 2);
      const offset = font.readUInt16BE(offsets + i * 2);
      if (offset === 0) return (code + delta) & 0xffff;
      const glyph = font.readUInt16BE(offsets + i * 2 + offset + (code - start) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };

  return (text, fontSize) => {
    let units = 0;
    for (const char of text) {
      const glyph = glyphOf(char.codePointAt(0) as number);
      if (glyph === 0) throw new Error(`${file} has no glyph for "${char}"`);
      units += advance(glyph);
    }
    return (units * fontSize) / unitsPerEm;
  };
}
