import type { MappingTarget } from '../contracts/leads.ts';

// The CSV a person imports leads from. They download this template, copy their leads into it, and upload it: the
// columns must be these, so nothing is guessed (no column-mapping screen). Order does not matter, upper or lower case
// does not matter, and a column left empty on a row is fine.
export const CSV_TEMPLATE: readonly { header: string; target: MappingTarget; sample: string[] }[] =
  [
    { header: 'Name', target: 'name', sample: ['Chloé Martin', 'Omar Haddad'] },
    { header: 'Phone', target: 'phone', sample: ['+971501234567', '+971521234567'] },
    { header: 'Email', target: 'email', sample: ['chloe@example.com', 'omar@example.com'] },
    {
      header: 'Notes',
      target: 'notes',
      sample: ['Asked about the Botox price', 'Wants a Saturday visit'],
    },
  ];

export const CSV_TEMPLATE_FILE = 'yan-crm-leads-template.csv';

const cell = (value: string) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The template file: a header row and two example rows (delete them, or overwrite them with real leads). */
export function csvTemplateText(): string {
  const rows = [CSV_TEMPLATE.map((c) => c.header)];
  for (let i = 0; i < 2; i += 1) rows.push(CSV_TEMPLATE.map((c) => c.sample[i] ?? ''));
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

const norm = (header: string) => header.replace(/^﻿/, '').trim().toLowerCase();

export type TemplateCheck =
  | { ok: true; mapping: Record<string, MappingTarget> }
  | { ok: false; missing: string[]; extra: string[]; duplicate: string[] };

/** Does a file's header row match the template? The mapping is keyed by the file's own header text. */
export function matchTemplate(headers: readonly string[]): TemplateCheck {
  const wanted = new Map(CSV_TEMPLATE.map((c) => [norm(c.header), c]));
  const seen = new Set<string>();
  const duplicate: string[] = [];
  const extra: string[] = [];
  const mapping: Record<string, MappingTarget> = {};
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
  const missing = CSV_TEMPLATE.filter((c) => !seen.has(norm(c.header))).map((c) => c.header);
  if (missing.length || extra.length || duplicate.length) {
    return { ok: false, missing, extra, duplicate };
  }
  return { ok: true, mapping };
}
