import type { CsvTarget } from '../../../contracts/csv.ts';

// Which column is which, for a lead file that may not follow the template. No one confirms this on screen, so it
// errs on the side of `custom`: a column that is not clearly a known field stays on the lead as an extra field, under
// its own header, and nothing is lost.
//
// 1. Header names: exact aliases first (English and Arabic), then a few safe word rules.
// 2. A header that only loosely says email or phone must also hold mostly emails or phone numbers.
// 3. A column whose header says nothing can still become the email or the phone when nearly every value is one,
//    as long as no column already got that field.
// One column each for name, first name, last name and email (a second one stays custom: the lead has one of each).
// Phone columns may repeat: the import keeps one as the lead's phone and the others as extra fields.

const EXACT: ReadonlyMap<string, CsvTarget> = new Map(
  (
    [
      [
        'name',
        [
          'name',
          'full name',
          'fullname',
          'contact name',
          'customer name',
          'client name',
          'lead name',
          'person name',
          'your name',
          'الاسم',
          'اسم',
          'الاسم الكامل',
          'اسم العميل',
        ],
      ],
      ['firstName', ['first name', 'firstname', 'given name', 'forename', 'الاسم الأول']],
      [
        'lastName',
        ['last name', 'lastname', 'surname', 'family name', 'اسم العائلة', 'الاسم الأخير'],
      ],
      [
        'title',
        [
          'title',
          'job title',
          'job',
          'position',
          'designation',
          'job role',
          'role',
          'occupation',
          'المسمى الوظيفي',
          'الوظيفة',
          'المنصب',
        ],
      ],
      [
        'email',
        [
          'email',
          'e mail',
          'mail',
          'email address',
          'e mail address',
          'work email',
          'business email',
          'البريد الإلكتروني',
          'البريد الالكتروني',
          'البريد',
          'ايميل',
          'إيميل',
        ],
      ],
      [
        'mobile',
        [
          'mobile',
          'mobile phone',
          'mobile number',
          'mobile no',
          'cell',
          'cell phone',
          'cellphone',
          'whatsapp',
          'whatsapp number',
          'جوال',
          'رقم الجوال',
          'موبايل',
          'واتساب',
          'رقم الواتساب',
        ],
      ],
      [
        'phone',
        [
          'phone',
          'phone number',
          'phone no',
          'tel',
          'telephone',
          'contact number',
          'number',
          'هاتف',
          'الهاتف',
          'رقم الهاتف',
          'رقم',
        ],
      ],
      [
        'corporatePhone',
        [
          'corporate phone',
          'company phone',
          'work phone',
          'office phone',
          'business phone',
          'office number',
          'landline',
          'هاتف العمل',
          'هاتف المكتب',
        ],
      ],
      [
        'company',
        [
          'company',
          'company name',
          'organisation',
          'organization',
          'organisation name',
          'organization name',
          'business name',
          'account name',
          'employer',
          'الشركة',
          'اسم الشركة',
          'المؤسسة',
        ],
      ],
      [
        'notes',
        [
          'note',
          'notes',
          'comment',
          'comments',
          'message',
          'remarks',
          'ملاحظات',
          'ملاحظة',
          'رسالة',
        ],
      ],
    ] as const
  ).flatMap(([target, names]) => names.map((n) => [n, target] as const)),
);

const CONTACT = new Set<CsvTarget>(['email', 'mobile', 'phone', 'corporatePhone']);
const ONE_EACH = new Set<CsvTarget>(['name', 'firstName', 'lastName', 'email']);
/** Header words that mean a number column is not a phone (an id, a price, a postcode ...). */
const NOT_PHONE =
  /\b(id|zip|postal|post code|postcode|code|amount|price|budget|cost|count|qty|quantity|ref|reference|order|invoice|age|year|date|time|timestamp|created|updated|modified|submitted|received|dob|birth|birthday|score|rating|size)\b/;
/** Exact aliases too vague to trust on their own ("Number" may be a row index): the values must back them up. */
const VAGUE = new Set(['number', 'رقم', 'mail', 'tel']);

/** Lower case, separators to spaces, one space, no trailing `*` or `:`. */
export function normaliseHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[_\-./\\:*()#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A loose header rule: a field and whether the column's values must back it up. */
function byWords(h: string): { target: CsvTarget; check: boolean } | null {
  const has = (re: RegExp) => re.test(h);
  const phoneWord = has(/\b(phone|tel|telephone|mobile|cell|whatsapp)\b|جوال|هاتف|موبايل|واتساب/);
  if (phoneWord && !has(NOT_PHONE)) {
    if (has(/\b(corporate|company|work|office|business|landline|switchboard)\b|العمل|المكتب/))
      return { target: 'corporatePhone', check: true };
    if (has(/\b(mobile|cell|whatsapp)\b|جوال|موبايل|واتساب/))
      return { target: 'mobile', check: true };
    return { target: 'phone', check: true };
  }
  if (has(/\be ?mail\b|البريد|ايميل|إيميل/)) return { target: 'email', check: true };
  if (has(/\bfirst\b/) && has(/\bname\b/)) return { target: 'firstName', check: false };
  if (has(/\b(last|sur|family)\b/) && has(/\bname\b/)) return { target: 'lastName', check: false };
  if (
    has(/\b(company|organisation|organization|employer)\b/) &&
    (h.split(' ').length === 1 || has(/\bname\b/))
  )
    return { target: 'company', check: false };
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Dates as Excel or a CSV writes them (2026-12-23, 23/12/2026, 12.23.26): digits and separators, but not a phone. */
const DATE = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](\d{2}|\d{4}))$/;
function looksLikePhone(value: string): boolean {
  if (!/^[+\d\s\-().]+$/.test(value) || DATE.test(value)) return false;
  const digits = value.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15;
}

/** Share of the column's non-empty values (first 200) that pass `test`; null when the column is empty. */
function share(
  rows: readonly (readonly string[])[],
  col: number,
  test: (v: string) => boolean,
): number | null {
  let seen = 0;
  let hits = 0;
  for (const row of rows) {
    const value = (row[col] ?? '').trim();
    if (!value) continue;
    seen += 1;
    if (test(value)) hits += 1;
    if (seen === 200) break;
  }
  return seen === 0 ? null : hits / seen;
}

const fits = (
  target: CsvTarget,
  rows: readonly (readonly string[])[],
  col: number,
  min: number,
) => {
  if (!CONTACT.has(target)) return true;
  const s = share(rows, col, target === 'email' ? (v) => EMAIL.test(v) : looksLikePhone);
  return s === null || s >= min;
};

/** Header text → CSV target, for every header. `rows` are the data rows (same column order). */
export function suggestMapping(
  headers: readonly string[],
  rows: readonly (readonly string[])[] = [],
): Record<string, CsvTarget> {
  const out: Record<string, CsvTarget> = {};
  const taken = new Set<CsvTarget>();
  const give = (header: string, target: CsvTarget) => {
    if (ONE_EACH.has(target) && taken.has(target)) return false;
    out[header] = target;
    taken.add(target);
    return true;
  };
  for (const header of headers) out[header] = 'custom';

  // Exact names win over loose ones, wherever the columns sit.
  headers.forEach((header, col) => {
    const name = normaliseHeader(header);
    const target = EXACT.get(name);
    if (target && (!VAGUE.has(name) || fits(target, rows, col, 0.5))) give(header, target);
  });
  headers.forEach((header, col) => {
    if (out[header] !== 'custom') return;
    const rule = byWords(normaliseHeader(header));
    if (rule && (!rule.check || fits(rule.target, rows, col, 0.5))) give(header, rule.target);
  });

  // Content only: a column of nearly all emails or phone numbers, when no column got that field by name.
  const hasPhone = () =>
    [...taken].some((t) => t === 'mobile' || t === 'phone' || t === 'corporatePhone');
  headers.forEach((header, col) => {
    if (out[header] !== 'custom' || NOT_PHONE.test(normaliseHeader(header))) return;
    if (!taken.has('email') && (share(rows, col, (v) => EMAIL.test(v)) ?? 0) >= 0.8)
      give(header, 'email');
    else if (!hasPhone() && (share(rows, col, looksLikePhone) ?? 0) >= 0.8) give(header, 'phone');
  });
  return out;
}

/**
 * Does this cell read as a known column header? Used to find the header row. `exactOnly` skips the word rules, for a
 * one-cell row where a title like "WhatsApp leads" would otherwise pass.
 */
export function isKnownHeader(cell: string, exactOnly = false): boolean {
  const name = normaliseHeader(cell);
  return name !== '' && (EXACT.has(name) || (!exactOnly && byWords(name) !== null));
}

/** Does the mapping reach anyone? A file without an email or phone column imports nothing. */
export function hasContactColumn(mapping: Readonly<Record<string, CsvTarget>>): boolean {
  return Object.values(mapping).some((t) => CONTACT.has(t));
}
