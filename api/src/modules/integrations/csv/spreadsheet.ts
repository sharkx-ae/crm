import { inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import { AppError } from '../../../lib/errors/index.ts';
import { type ParsedCsv, parseCsv, toTable } from './parse.ts';

// Any uploaded lead file → a table. Excel (.xlsx, .xlsm, .ods: a zip; .xls: an OLE container) is read with SheetJS,
// first sheet only, values only (no formulas run, no styles, no macros). Anything else is read as UTF-8 CSV text.
// The kind comes from the bytes, never from the file name.

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
/** What a 5 MB workbook may unpack to. A real one with 10_000 rows is far below; a zip bomb is far above. This also
 * bounds the whole sheet SheetJS reads (no row cut-off, which would drop rows silently after blank ones). */
const MAX_UNZIPPED = 64 * 1024 * 1024;
const MAX_ENTRIES = 5_000;
const MAX_CELL = 2_000;

const fail = (reason: string): never => {
  throw new AppError('VALIDATION', { details: { reason } });
};

const startsWith = (bytes: Uint8Array, magic: readonly number[]) =>
  magic.every((b, i) => bytes[i] === b);

/**
 * Inflates every entry of the zip with a running output cap, so the declared sizes cannot lie: a file that would
 * unpack past MAX_UNZIPPED is refused before SheetJS opens it. ZIP64 and unknown compression are refused too.
 */
export function assertZipSafe(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, true) : -1);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, true) : -1);

  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail('unreadable');
  const entries = u16(eocd + 10);
  const cdOffset = u32(eocd + 16);
  if (entries === 0xffff || cdOffset === 0xffffffff) fail('unreadable');
  if (entries > MAX_ENTRIES) fail('file_too_large');

  let p = cdOffset;
  let budget = MAX_UNZIPPED;
  for (let n = 0; n < entries; n++) {
    if (u32(p) !== 0x02014b50) fail('unreadable');
    const method = u16(p + 10);
    const packed = u32(p + 20);
    const unpacked = u32(p + 24);
    const local = u32(p + 42);
    if (packed === 0xffffffff || unpacked === 0xffffffff || local === 0xffffffff)
      fail('unreadable');
    if (u32(local) !== 0x04034b50) fail('unreadable');
    const dataAt = local + 30 + u16(local + 26) + u16(local + 28);
    if (dataAt + packed > bytes.length) fail('unreadable');
    if (method === 0) {
      budget -= packed;
    } else if (method === 8) {
      try {
        const out = inflateRawSync(bytes.subarray(dataAt, dataAt + packed), {
          maxOutputLength: Math.max(1, budget),
        });
        budget -= out.length;
      } catch {
        fail('file_too_large');
      }
    } else {
      fail('unreadable');
    }
    if (budget < 0) fail('file_too_large');
    p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
  }
}

/** A cell as text: whole numbers keep every digit (a phone saved as a number), dates become YYYY-MM-DD. */
export function cellText(value: unknown): string {
  let text: string;
  if (value === null || value === undefined) text = '';
  else if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) text = '';
    else {
      const iso = value.toISOString();
      text = iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
    }
  } else if (typeof value === 'number') {
    text = Number.isInteger(value) && Math.abs(value) < 1e16 ? value.toFixed(0) : String(value);
  } else text = String(value);
  if (text.length > MAX_CELL) fail('cell_too_long');
  return text;
}

function readWorkbook(bytes: Uint8Array): ParsedCsv {
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(bytes, {
      type: 'buffer',
      dense: true,
      cellDates: true,
      cellFormula: false,
      cellHTML: false,
      cellNF: false,
      cellStyles: false,
      cellText: false,
      bookVBA: false,
      sheets: 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message.toLowerCase() : '';
    // SheetJS says "password-protected" for a protected workbook; any other failure is a damaged or unknown file.
    return fail(message.includes('password') ? 'encrypted' : 'unreadable');
  }
  const name = book.SheetNames[0];
  const sheet = name ? book.Sheets[name] : undefined;
  if (!sheet) return fail('empty');
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: false,
  });
  const records = grid.map((row) => (Array.isArray(row) ? row.map(cellText) : []));
  return toTable(records);
}

/** The uploaded bytes (or CSV text from an older caller) → headers and rows. */
export function parseLeadFile(input: string | Uint8Array): ParsedCsv {
  if (typeof input === 'string') return parseCsv(input);
  if (input.length === 0) return fail('empty');
  if (startsWith(input, ZIP)) {
    assertZipSafe(input);
    return readWorkbook(input);
  }
  if (startsWith(input, OLE)) return readWorkbook(input);
  const text = new TextDecoder('utf-8', { fatal: false }).decode(input);
  return parseCsv(text);
}
