// The optional CSV template a person can download and copy their leads into. Any CSV or Excel file imports: the api
// finds the name, email, phone, company and title columns by their names and values, and keeps every other column on
// the lead as an extra field. The template only gives a clean start.
export const CSV_TEMPLATE: readonly { header: string; sample: string[] }[] = [
  { header: 'First Name', sample: ['Chloé', 'Omar'] },
  { header: 'Last Name', sample: ['Martin', 'Haddad'] },
  { header: 'Title', sample: ['Head of marketing', 'Owner'] },
  { header: 'Email', sample: ['chloe@example.com', 'omar@example.com'] },
  { header: 'Mobile', sample: ['+971501234567', '+971521234567'] },
  { header: 'Phone', sample: ['+97142345678', ''] },
  { header: 'Corporate Phone', sample: ['+97143456789', ''] },
  { header: 'Company Name', sample: ['Acme Clinics', 'Haddad Dental'] },
  { header: 'Notes', sample: ['Asked about the Botox price', 'Wants a Saturday visit'] },
];

export const CSV_TEMPLATE_FILE = 'yan-crm-leads-template.csv';

const cell = (value: string) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The template file: a header row and two example rows (delete them, or overwrite them with real leads). */
export function csvTemplateText(): string {
  const rows = [CSV_TEMPLATE.map((c) => c.header)];
  for (let i = 0; i < 2; i += 1) rows.push(CSV_TEMPLATE.map((c) => c.sample[i] ?? ''));
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
