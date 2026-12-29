import type { StaffLeadRow, UpdateLeadRequest } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { instantOf, wallClock } from './appointment.ts';

// The rules of the Edit lead screen (M24 S8), the web's lead-edit-form.tsx without the screen: what the form starts
// with, what is sent (only what changed), what the api refused and whether a lost answer was a save after all.

/** The text fields in the web's order, with the web's limits. The appointment comes after them. */
export const TEXT_FIELDS = ['name', 'phone', 'email', 'campaign', 'services', 'product'] as const;
export type TextFieldName = (typeof TEXT_FIELDS)[number];
export type EditField = TextFieldName | 'appointment';
export const LIMITS: Record<TextFieldName, number> = {
  name: 120,
  phone: 40,
  email: 254,
  campaign: 200,
  services: 500,
  product: 200,
};

/** The appointment is two halves here: a day ("2026-12-01") and a time ("09:30"), either may be empty while choosing. */
export type EditForm = Record<TextFieldName, string> & { day: string; time: string };

export function formOf(lead: StaffLeadRow, timeZone: string): EditForm {
  const at = lead.appointmentAt ? wallClock(lead.appointmentAt, timeZone) : '';
  return {
    name: lead.name ?? '',
    phone: lead.phone ?? '',
    email: lead.email ?? '',
    campaign: lead.campaign ?? '',
    services: lead.services ?? '',
    product: lead.product ?? '',
    day: at.slice(0, 10),
    time: at.slice(11, 16),
  };
}

const appointmentOf = (f: EditForm) => (f.day && f.time ? `${f.day}T${f.time}` : '');
const half = (f: EditForm) => Boolean(f.day) !== Boolean(f.time);

export function changedFields(start: EditForm, form: EditForm): EditField[] {
  const changed: EditField[] = TEXT_FIELDS.filter((f) => form[f].trim() !== start[f].trim());
  if (half(form) || appointmentOf(form) !== appointmentOf(start)) changed.push('appointment');
  return changed;
}

/**
 * What a save would send: what changed, and the `unsure` fields. Those went with a save whose answer was lost and that
 * was not seen as saved: the new value may be stored by now, so even the old one typed back is a change.
 */
export function fieldsToSave(
  start: EditForm,
  form: EditForm,
  unsure: readonly EditField[] = [],
): EditField[] {
  const changed = changedFields(start, form);
  return [...changed, ...unsure.filter((f) => !changed.includes(f))];
}

/**
 * The body of the save: the fields of `fieldsToSave` only, an emptied one as null (which clears it). Null when a day or a
 * time is chosen without the other: that cannot be saved.
 */
export function updateOf(
  projectId: string,
  start: EditForm,
  form: EditForm,
  unsure: readonly EditField[] = [],
): UpdateLeadRequest | null {
  const changed = fieldsToSave(start, form, unsure);
  if (changed.includes('appointment') && half(form)) return null;
  const body: UpdateLeadRequest = { projectId };
  for (const field of changed) {
    body[field] = (field === 'appointment' ? appointmentOf(form) : form[field].trim()) || null;
  }
  return body;
}

export type FieldCode = 'phone_invalid' | 'email_invalid' | 'phone_taken' | 'contact_needs_key';
const CODES: readonly string[] = [
  'phone_invalid',
  'email_invalid',
  'phone_taken',
  'contact_needs_key',
];

/** What the api says is wrong with a field, or null when the failure is not about one. */
export function fieldErrors(error: unknown): Partial<Record<TextFieldName, FieldCode>> | null {
  if (!(error instanceof ApiError) || !Array.isArray(error.details?.issues)) return null;
  const found: Partial<Record<TextFieldName, FieldCode>> = {};
  for (const issue of error.details.issues as { path?: string; code?: string }[]) {
    const field = TEXT_FIELDS.find((f) => f === issue.path);
    if (field && issue.code && CODES.includes(issue.code)) found[field] = issue.code as FieldCode;
  }
  return Object.keys(found).length > 0 ? found : null;
}

/**
 * No answer, or none that says what happened (a server error): the change may have been made. A refusal (422, 409, 403,
 * 404, 429) says that it was not.
 */
export const answerLost = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.kind !== 'api' || error.status >= 500;

// The api takes Arabic, Persian and full-width digits too. In each of their rows the digit is the code's last four bits.
const latinDigits = (text: string) =>
  text.replace(/[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/g, (d) => String(d.charCodeAt(0) & 0xf));

// The countries the api reads a number without a country code in (its modules/leads/phone.ts): the UAE and Morocco.
const HOME_CODES = ['971', '212'];

// The extensions the api's phone library takes off the end of a number before it stores it: its own pattern
// (libphonenumber-js, createExtensionPattern), in the same order. After the digits are made Latin.
const EXT_END = new RegExp(
  `(?:${[
    ';ext=\\d{1,20}',
    // Named: "ext", "extension", "доб", "anexo", also in full-width letters.
    '[ \\u00A0\\t,]*(?:e?xt(?:ensi(?:o\\u0301?|\\u00F3))?n?|\\uFF45?\\uFF58\\uFF54\\uFF4E?|\\u0434\\u043E\\u0431|anexo)[:.\\uFF0E]?[ \\u00A0\\t,-]*\\d{1,20}#?',
    // One sign or a short word: "x", "#", "~", "int".
    '[ \\u00A0\\t,]*(?:[x\\uFF58#\\uFF03~\\uFF5E]|int|\\uFF49\\uFF4E\\uFF54)[:.\\uFF0E]?[ \\u00A0\\t,-]*\\d{1,9}#?',
    '[- ]+\\d{1,6}#',
    // What a phone's own keypad writes to dial on: ",,", ";" and ",".
    '[ \\u00A0\\t]*(?:,{2}|;)[:.\\uFF0E]?[ \\u00A0\\t,-]*\\d{1,15}#?',
    '[ \\u00A0\\t]*,+[:.\\uFF0E]?[ \\u00A0\\t,-]*\\d{1,9}#?',
  ].join('|')})$`,
  'i',
);

/** The number without what the api does not keep: signs after its end, then an extension. */
const withoutExtension = (text: string) => text.replace(/[^\d#]+$/, '').replace(EXT_END, '');

/**
 * The api writes a phone as E.164: what was typed as "050 123 4567" or "+971 (0)50 123 4567" is read back as
 * +971501234567. The whole number must match, never only its end: a cut-off number was not saved.
 */
function samePhone(stored: string | null, typed: string): boolean {
  const saved = (stored ?? '').replace(/\D/g, '');
  const text = withoutExtension(latinDigits(typed));
  const all = text.replace(/\D/g, '');
  const plus = /^\D*[+\uFF0B]/.test(text);
  const digits = !plus && all.startsWith('00') ? all.slice(2) : all;
  if (!saved || !digits) return false;
  const international = plus || all.startsWith('00');
  const national = digits.replace(/^0/, '');
  const readings = international ? [digits] : [digits, ...HOME_CODES.map((c) => c + national)];
  // The api drops the 0 that some write after the country code (one to three digits).
  return readings.some(
    (n) =>
      saved === n ||
      [1, 2, 3].some((at) => n[at] === '0' && saved === n.slice(0, at) + n.slice(at + 1)),
  );
}

/** Does the lead, read again, show what was sent? Then the save worked and only its answer was lost. */
export function showsSent(body: UpdateLeadRequest, lead: StaffLeadRow, timeZone: string): boolean {
  return (
    TEXT_FIELDS.every((field) => {
      const sent = body[field];
      if (sent === undefined) return true;
      if (field === 'phone' && sent) return samePhone(lead.phone, sent);
      const stored = lead[field] ?? '';
      return field === 'email'
        ? stored.toLowerCase() === (sent ?? '').toLowerCase()
        : stored === (sent ?? '');
    }) && showsAppointment(body, lead, timeZone)
  );
}

function showsAppointment(body: UpdateLeadRequest, lead: StaffLeadRow, timeZone: string): boolean {
  if (body.appointment === undefined) return true;
  if (!body.appointment) return lead.appointmentAt === null;
  if (lead.appointmentAt === null) return false;
  return (
    wallClock(lead.appointmentAt, timeZone) === body.appointment ||
    // A time the clocks skip reads back an hour later.
    Date.parse(lead.appointmentAt) === instantOf(body.appointment, timeZone)
  );
}
