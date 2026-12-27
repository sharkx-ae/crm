// RFC 4180 CSV for the exports (M18 S2). Ported from web/src/lib/csv.ts, so the file the phone builds is the file the web's
// server builds: the same cells, columns, order and rules. A test compares the two.

const FORMULA = /^[=+\-@\t\r|\uFF1D]/;
// A phone in E.164 starts with + but is not a formula: guarding it would show the apostrophe in the Phone column.
const E164 = /^\+[1-9]\d{6,14}$/;

/**
 * One cell: spreadsheet-injection guard, then RFC 4180 quoting. A lead's name comes from strangers, and a spreadsheet would
 * run a cell that starts like a formula, so it gets a leading quote.
 */
export function csvField(value: string): string {
  const guarded = FORMULA.test(value) && !E164.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(guarded)) return `"${guarded.replaceAll('"', '""')}"`;
  return guarded;
}

/** Rows joined with CRLF, including the trailing break RFC 4180 files carry. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return `${rows.map((row) => row.map(csvField).join(',')).join('\r\n')}\r\n`;
}

/** "Lumière Aesthetics" → "Lumi-re-Aesthetics": the client piece of the file name. */
export function clientSlug(name: string): string {
  const slug = name.replace(/\W+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'client';
}

export type LeadCsvLabels = {
  name: string;
  phone: string;
  email: string;
  source: string;
  campaign: string;
  status: string;
  reason: string;
  owner: string;
  received: string;
};

export type LeadCsvRow = {
  name: string | null;
  phone: string | null;
  email: string | null;
  source: string;
  campaign: string | null;
  status: string;
  reason: string | null;
  receivedAt: string;
  ownerName?: string | null;
};

const cell = (value: string | null | undefined): string => value ?? '';

/** Received is always UTC, whatever offset the api sent. An unreadable stamp is left as it arrived. */
export function receivedIso(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

/** Header row of the leads file (with CRLF). */
export function leadsCsvHeader(labels: LeadCsvLabels): string {
  return toCsv([
    [
      labels.name,
      labels.phone,
      labels.email,
      labels.source,
      labels.campaign,
      labels.status,
      labels.reason,
      labels.owner,
      labels.received,
    ],
  ]);
}

/** A chunk of lead rows as RFC 4180 lines (an empty string when there are none). */
export function leadsCsvChunk(rows: readonly LeadCsvRow[]): string {
  if (rows.length === 0) return '';
  return toCsv(
    rows.map((row) => [
      cell(row.name),
      cell(row.phone),
      cell(row.email),
      row.source,
      cell(row.campaign),
      row.status,
      cell(row.reason),
      cell(row.ownerName),
      receivedIso(row.receivedAt),
    ]),
  );
}

export const leadsCsv = (labels: LeadCsvLabels, rows: readonly LeadCsvRow[]): string =>
  leadsCsvHeader(labels) + leadsCsvChunk(rows);

/** A byte-order mark at the start, so a spreadsheet reads the names as UTF-8. */
export const BOM = '\uFEFF';
