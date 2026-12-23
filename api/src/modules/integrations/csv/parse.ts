import type { CsvTarget } from '../../../contracts/csv.ts';
import { AppError } from '../../../lib/errors/index.ts';

// Hand-written RFC 4180 parser (no CSV library). Cells that start with = + - @ or a tab stay text:
// nothing here executes them, and the import summary never prints a cell.

const MAX_ROWS = 10_000;
const MAX_COLS = 50;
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
    if (row.length > MAX_COLS) fail('too_many_columns');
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

/** UTF-8 text in, rows out. Throws before returning when the file is over 10_000 data rows. */
export function parseCsv(raw: string): ParsedCsv {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  if (text.trim() === '') fail('empty');
  const delimiter = delimiterOf(headerLineOf(text));
  const records = parseRecords(text, delimiter);
  const header = records[0] ?? [];
  if (header.length === 0) fail('empty');
  const headers = header.map((cell) => cell.trim());
  if (headers.some((h) => h.length === 0)) fail('empty_header');
  if (new Set(headers).size !== headers.length) fail('duplicate_headers');
  if (headers.length > MAX_COLS) fail('too_many_columns');

  const rows: string[][] = [];
  for (const record of records.slice(1)) {
    if (record.length === 1 && record[0] === '') continue;
    if (record.every((cell) => cell.trim() === '')) continue;
    if (rows.length === MAX_ROWS) fail('too_many_rows');
    const cells = headers.map((_, i) => record[i] ?? '');
    if (record.length > headers.length) fail('too_many_columns');
    rows.push(cells);
  }
  if (rows.length === 0) fail('empty');
  return { headers, rows };
}

const KNOWN: readonly [CsvTarget, readonly string[]][] = [
  ['name', ['name', 'full name', 'full_name', 'الاسم']],
  ['firstName', ['first name', 'first_name', 'firstname', 'given name']],
  ['lastName', ['last name', 'last_name', 'lastname', 'surname', 'family name']],
  ['title', ['title', 'job title', 'job_title', 'position']],
  ['email', ['email', 'e-mail', 'mail']],
  ['mobile', ['mobile', 'mobile phone', 'cell', 'whatsapp', 'جوال']],
  ['phone', ['phone', 'phone number', 'tel', 'telephone', 'هاتف']],
  ['corporatePhone', ['corporate phone', 'company phone', 'work phone', 'office phone']],
  ['company', ['company', 'company name', 'organisation', 'organization']],
  ['notes', ['note', 'notes', 'message', 'comment']],
];
const BY_HEADER = new Map(
  KNOWN.flatMap(([target, names]) => names.map((n) => [n, target] as const)),
);

/** Trim and case-fold. Anything that is not a known header becomes `custom` for the user to confirm. */
export function suggestMapping(headers: string[]): Record<string, CsvTarget> {
  const out: Record<string, CsvTarget> = {};
  for (const header of headers)
    out[header] = BY_HEADER.get(header.trim().toLowerCase()) ?? 'custom';
  return out;
}
