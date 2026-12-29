// The PNG inside an ICO file (M24 S7). Phones do not draw ICO, so the biggest picture in the file that is a PNG is
// taken out and drawn. The bytes come from a client's website: every read is checked against the length of the file.

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEADER = 6;
const ENTRY = 16;
// Signature (8) and the IHDR chunk (4 length, 4 name, 13 data, 4 check).
const SMALLEST_PNG = 33;

/** The biggest PNG in the file, or null: not an ICO, broken, or an old ICO that holds only bitmaps. */
export function pngFromIco(b: Uint8Array): Uint8Array | null {
  const at = (i: number) => b[i] ?? 0;
  if (b.length < HEADER || at(0) !== 0 || at(1) !== 0 || at(2) !== 1 || at(3) !== 0) return null;
  const count = at(4) + at(5) * 0x100;
  const table = HEADER + count * ENTRY;
  if (count === 0 || table > b.length) return null;

  const le32 = (i: number) =>
    at(i) + at(i + 1) * 0x100 + at(i + 2) * 0x10000 + at(i + 3) * 0x1000000;
  const be32 = (i: number) =>
    at(i) * 0x1000000 + at(i + 1) * 0x10000 + at(i + 2) * 0x100 + at(i + 3);
  let best: Uint8Array | null = null;
  let bestArea = 0;
  for (let entry = HEADER; entry < table; entry += ENTRY) {
    const size = le32(entry + 8);
    const offset = le32(entry + 12);
    if (size < SMALLEST_PNG || offset < table || offset + size > b.length) continue;
    if (!PNG.every((byte, i) => at(offset + i) === byte)) continue; // a bitmap
    // The first chunk must be IHDR ("IHDR" = 0x49484452). Its size is trusted over the one in the ICO table.
    if (be32(offset + 8) !== 13 || be32(offset + 12) !== 0x49484452) continue;
    const area = be32(offset + 16) * be32(offset + 20);
    if (area > bestArea) {
      best = b.subarray(offset, offset + size);
      bestArea = area;
    }
  }
  return best;
}
