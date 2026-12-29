import type { StaffLeadRow, UpdateLeadRequest } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { wallClock } from './appointment.ts';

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
 * The body of the save: the changed fields only, an emptied one as null (which clears it). Null when a day or a time is
 * chosen without the other: that cannot be saved.
 */
export function updateOf(
  projectId: string,
  start: EditForm,
  form: EditForm,
): UpdateLeadRequest | null {
  const changed = changedFields(start, form);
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

// The api writes a phone as E.164: what was typed as "050 123 4567" is read back as +971501234567.
function samePhone(stored: string | null, typed: string): boolean {
  const digits = typed.replace(/\D/g, '').replace(/^0+/, '');
  return digits.length >= 6 && (stored ?? '').replace(/\D/g, '').endsWith(digits);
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
  return (
    lead.appointmentAt !== null && wallClock(lead.appointmentAt, timeZone) === body.appointment
  );
}
