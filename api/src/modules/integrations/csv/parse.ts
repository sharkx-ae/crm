import { AppError } from '../../../lib/errors/index.ts';
import { isKnownHeader } from './detect.ts';

// Hand-written RFC 4180 parser (no CSV library). Cells that start with = + - @ or a tab stay text:
// nothing here executes them, and the import summary never prints a cell.

const MAX_ROWS = 10_000;
const MAX_COLS = 50;
const MAX_RAW_CELLS = 1_000;
const MAX_CELL = 2_000;
const MAX_HEADER = 200;

export type ParsedCsv = { headers: string[]; rows: string[][] };

const fail = (reason: string): never => {
  throw new AppError('VALIDATION', { details: { reason } });
};

type Delimiter = ',' | ';' | '\t';
const DELIMITERS: readonly Delimiter[] = [',', ';', '\t'];

/**
 * Delimiter from the first 10 non-blank lines (unquoted counts): the one with the highest count on any single line
 * wins, so a title row such as "Leads export" or "Export, December" above a `Name;Email;Phone` header does not decide
 * it. Ties go to the comma, then the semicolon.
 */
function delimiterOf(text: string): Delimiter {
  const best = new Map<Delimiter, number>(DELIMITERS.map((d) => [d, 0]));
  let line = new Map<Delimiter, number>(DELIMITERS.map((d) => [d, 0]));
  let lines = 0;
  let filled = false;
  let quoted = false;
  const endLine = () => {
    for (const d of DELIMITERS) best.set(d, Math.max(best.get(d) ?? 0, line.get(d) ?? 0));
    if (filled) lines += 1;
    line = new Map(DELIMITERS.map((d) => [d, 0]));
    filled = false;
  };
  for (let i = 0; i < text.length && lines < 10; i++) {
    const c = text[i] as string;
    if (c === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
      filled = true;
      continue;
    }
    if (quoted) continue;
    if (c === '\n' || c === '\r') {
      endLine();
      continue;
    }
    if (c.trim() !== '') filled = true;
    if (line.has(c as Delimiter)) line.set(c as Delimiter, (line.get(c as Delimiter) ?? 0) + 1);
  }
  endLine();
  let pick: Delimiter = ',';
  for (const d of DELIMITERS) if ((best.get(d) ?? 0) > (best.get(pick) ?? 0)) pick = d;
  return pick;
}

function parseRecords(text: string, delimiter: Delimiter): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let sawChar = false;

  const pushField = () => {
    if (field.length > MAX_CELL) fail('cell_too_long');
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    const blank = row.every((cell) => cell.trim() === '');
    // Trailing empty cells are fine here; `toTable` checks the real width. This only bounds a pathological row.
    if (!blank && row.length > MAX_RAW_CELLS) fail('too_many_columns');
    // A row of empty cells (`,,,,` that Excel writes for a formatted but empty range) is not kept and not counted, so
    // only real rows reach the cap: header, title rows and up to 10_000 data rows, with slack for title rows.
    if (!blank) {
      if (records.length > MAX_ROWS + 1_000) fail('too_many_rows');
      records.push(row);
    }
    row = [];
    sawChar = false;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') {
      quoted = true;
      sawChar = true;
      continue;
    }
    if (c === delimiter) {
      pushField();
      sawChar = true;
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      // A blank line is not a data row. A quoted field that contains a newline is already consumed above.
      if (!sawChar && field === '' && row.length === 0) continue;
      pushField();
      pushRow();
      continue;
    }
    field += c;
    sawChar = true;
  }
  if (quoted) fail('unclosed_quote');
  if (sawChar || field !== '' || row.length > 0) {
    pushField();
    pushRow();
  }
  return records;
}

/**
 * Records (header first) → a table. Built for files that do not follow the template: leading blank rows are skipped,
 * a blank header becomes "Column N", a repeated one "Phone (2)", and the width is the last column that holds anything.
 * Throws past 10_000 data rows or 50 columns.
 */
export function toTable(records: readonly (readonly string[])[]): ParsedCsv {
  const filled = (record: readonly string[]) => record.some((cell) => cell.trim() !== '');
  const count = (record: readonly string[]) => record.filter((cell) => cell.trim() !== '').length;
  if (!records.some(filled)) fail('empty');
  // The header is the first of the first 10 filled rows that names a known column (Email, Phone, الاسم ...), even when
  // it names only some of them (a one-cell row only by an exact name). Without one, title rows (a "Leads export" or "Leads export | December 2026" line) are
  // skipped: when a row has 3 cells or more, the header is the first row with at most one cell fewer than that.
  const top = records
    .map((record, index) => {
      const n = count(record);
      return { index, n, known: record.some((cell) => isKnownHeader(cell, n < 2)) };
    })
    .filter((r) => r.n > 0)
    .slice(0, 10);
  const most = Math.max(...top.map((r) => r.n));
  const start =
    (top.find((r) => r.known) ?? (most >= 3 ? top.find((r) => r.n >= most - 1) : top[0]))?.index ??
    top[0]?.index ??
    0;
  const header = records[start] ?? [];
  const body = records.slice(start + 1).filter(filled);
  if (body.length === 0) fail('empty');
  if (body.length > MAX_ROWS) fail('too_many_rows');

  const lastFilled = (record: readonly string[]) => {
    for (let i = record.length - 1; i >= 0; i--) if ((record[i] ?? '').trim() !== '') return i + 1;
    return 0;
  };
  const width = Math.max(lastFilled(header), ...body.map(lastFilled));
  if (width > MAX_COLS) fail('too_many_columns');

  const seen = new Map<string, number>();
  const headers = Array.from({ length: width }, (_, i) => {
    const base = (header[i] ?? '').trim().slice(0, MAX_HEADER) || `Column ${i + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    if (n === 1) return base;
    // The contract caps a header at 200 characters, so the " (2)" suffix takes its room from the name.
    const suffix = ` (${n})`;
    return `${base.slice(0, MAX_HEADER - suffix.length)}${suffix}`;
  });
  const rows = body.map((record) => headers.map((_, i) => record[i] ?? ''));
  return { headers, rows };
}

/** CSV text in (comma, semicolon or tab separated), rows out. Throws before returning when the file is over 10_000 data rows. */
export function parseCsv(raw: string): ParsedCsv {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  if (text.trim() === '') fail('empty');
  return toTable(parseRecords(text, delimiterOf(text)));
}
