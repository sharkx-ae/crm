import type { CsvTarget } from '../contracts/csv.ts';

// The CSV a person imports leads from. They download this template, copy their leads into it, and upload it. Only
// these columns are accepted, so nothing is guessed (no column-mapping screen). Order and upper or lower case do not
// matter, a column they do not use can be left out, and a column left empty on a row is fine. A file needs at least one
// email or phone column; a row with neither is skipped by the import.
export const CSV_TEMPLATE: readonly { header: string; target: CsvTarget; sample: string[] }[] = [
  { header: 'First Name', target: 'firstName', sample: ['Chloé', 'Omar'] },
  { header: 'Last Name', target: 'lastName', sample: ['Martin', 'Haddad'] },
  { header: 'Title', target: 'title', sample: ['Head of marketing', 'Owner'] },
  { header: 'Email', target: 'email', sample: ['chloe@example.com', 'omar@example.com'] },
  { header: 'Mobile', target: 'mobile', sample: ['+971501234567', '+971521234567'] },
  { header: 'Phone', target: 'phone', sample: ['+97142345678', ''] },
  { header: 'Corporate Phone', target: 'corporatePhone', sample: ['+97143456789', ''] },
  { header: 'Company Name', target: 'company', sample: ['Acme Clinics', 'Haddad Dental'] },
  {
    header: 'Notes',
    target: 'notes',
    sample: ['Asked about the Botox price', 'Wants a Saturday visit'],
  },
];

/** Columns of the earlier template, still accepted so a file made from it imports as before. */
const LEGACY: readonly { header: string; target: CsvTarget }[] = [
  { header: 'Name', target: 'name' },
];

/** A file must have one of these, or no row could reach anyone. */
const CONTACT: readonly CsvTarget[] = ['email', 'mobile', 'phone', 'corporatePhone'];

export const CSV_TEMPLATE_FILE = 'yan-crm-leads-template.csv';

const cell = (value: string) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The template file: a header row and two example rows (delete them, or overwrite them with real leads). */
export function csvTemplateText(): string {
  const rows = [CSV_TEMPLATE.map((c) => c.header)];
  for (let i = 0; i < 2; i += 1) rows.push(CSV_TEMPLATE.map((c) => c.sample[i] ?? ''));
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** The template headers that carry a phone or an email, for the "add one of these" message. */
export const CSV_CONTACT_HEADERS = CSV_TEMPLATE.filter((c) => CONTACT.includes(c.target)).map(
  (c) => c.header,
);

const norm = (header: string) => header.replace(/^﻿/, '').trim().toLowerCase();

export type TemplateCheck =
  | { ok: true; mapping: Record<string, CsvTarget> }
  | { ok: false; noContact: boolean; extra: string[]; duplicate: string[] };

/** Does a file's header row fit the template? The mapping is keyed by the file's own header text. */
export function matchTemplate(headers: readonly string[]): TemplateCheck {
  const wanted = new Map([...CSV_TEMPLATE, ...LEGACY].map((c) => [norm(c.header), c]));
  const seen = new Set<string>();
  const duplicate: string[] = [];
  const extra: string[] = [];
  const mapping: Record<string, CsvTarget> = {};
  for (const header of headers) {
    const key = norm(header);
    const column = wanted.get(key);
    if (!column) {
      extra.push(header.trim() || '(empty)');
      continue;
    }
    if (seen.has(key)) duplicate.push(column.header);
    seen.add(key);
    mapping[header] = column.target;
  }
  const noContact = !Object.values(mapping).some((target) => CONTACT.includes(target));
  if (noContact || extra.length || duplicate.length) {
    return { ok: false, noContact, extra, duplicate };
  }
  return { ok: true, mapping };
}
