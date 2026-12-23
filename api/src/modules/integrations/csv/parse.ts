import { AppError } from '../../../lib/errors/index.ts';

// Hand-written RFC 4180 parser (no CSV library). Cells that start with = + - @ or a tab stay text:
// nothing here executes them, and the import summary never prints a cell.

const MAX_ROWS = 10_000;
const MAX_COLS = 50;
const MAX_RAW_CELLS = 1_000;
const MAX_CELL = 2_000;

export type ParsedCsv = { headers: string[]; rows: string[][] };

const fail = (reason: string): never => {
  throw new AppError('VALIDATION', { details: { reason } });
};

/** Delimiter from the header record: more unquoted semicolons than commas means `;`, otherwise `,`. */
function delimiterOf(headerLine: string): ',' | ';' {
  let commas = 0;
  let semis = 0;
  let quoted = false;
  for (let i = 0; i < headerLine.length; i++) {
    const c = headerLine[i];
    if (c === '"') {
      if (quoted && headerLine[i + 1] === '"') {
        i++;
        continue;
      }
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (c === ',') commas++;
    else if (c === ';') semis++;
  }
  return semis > commas ? ';' : ',';
}

function headerLineOf(text: string): string {
  let quoted = false;
  let line = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        line += '""';
        i++;
        continue;
      }
      quoted = !quoted;
      line += c;
      continue;
    }
    if (!quoted && (c === '\n' || c === '\r')) break;
    line += c;
  }
  return line;
}

function parseRecords(text: string, delimiter: ',' | ';'): string[][] {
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
    // Trailing empty cells are fine here; `toTable` checks the real width. This only bounds a pathological row.
    if (row.length > MAX_RAW_CELLS) fail('too_many_columns');
    // Header, up to 10_000 data rows and some slack for rows of empty cells; past that the file is too long anyway.
    if (records.length > MAX_ROWS + 1_000) fail('too_many_rows');
    records.push(row);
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
  // The header is the first filled row, except that single-cell rows (a title like "Leads export") are skipped when one
  // of the first 10 filled rows has 3 cells or more. A header that names only some columns is still the header.
  const top = records
    .map((record, index) => ({ index, n: count(record) }))
    .filter((r) => r.n > 0)
    .slice(0, 10);
  const most = Math.max(...top.map((r) => r.n));
  const start = (most >= 3 ? top.find((r) => r.n >= 2) : top[0])?.index ?? top[0]?.index ?? 0;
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
    const base = (header[i] ?? '').trim().slice(0, 200) || `Column ${i + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n === 1 ? base : `${base} (${n})`;
  });
  const rows = body.map((record) => headers.map((_, i) => record[i] ?? ''));
  return { headers, rows };
}

/** UTF-8 text in, rows out. Throws before returning when the file is over 10_000 data rows. */
export function parseCsv(raw: string): ParsedCsv {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  if (text.trim() === '') fail('empty');
  const delimiter = delimiterOf(headerLineOf(text));
  return toTable(parseRecords(text, delimiter));
}
