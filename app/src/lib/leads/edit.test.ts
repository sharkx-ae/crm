import { describe, expect, it } from 'vitest';
import type { StaffLeadRow } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { wallClock } from './appointment.ts';
import { answerLost, changedFields, fieldErrors, formOf, showsSent, updateOf } from './edit.ts';

const lead = {
  name: 'Layla',
  phone: '+971501234567',
  email: 'layla@example.com',
  campaign: 'Spring',
  services: null,
  product: 'Gold plan',
  appointmentAt: '2026-12-01T05:30:00.000Z',
} as StaffLeadRow;
const zone = 'Asia/Dubai';
const start = formOf(lead, zone);

describe('edit a lead (M24 S8)', () => {
  it('starts from the lead, with the appointment on the clock of the client project', () => {
    expect(start).toMatchObject({ day: '2026-12-01', time: '09:30', services: '' });
    expect(wallClock('2026-12-01T20:00:00.000Z', zone)).toBe('2026-12-02T00:00');
    expect(changedFields(start, start)).toEqual([]);
    expect(changedFields(start, { ...start, name: ' Layla ' })).toEqual([]);
  });

  it('sends only what changed', () => {
    expect(updateOf('p', start, { ...start, name: ' Layla H ' })).toEqual({
      projectId: 'p',
      name: 'Layla H',
    });
    expect(updateOf('p', start, { ...start, time: '10:00' })).toEqual({
      projectId: 'p',
      appointment: '2026-12-01T10:00',
    });
  });

  it('clears an emptied field and a cleared appointment with null', () => {
    expect(updateOf('p', start, { ...start, campaign: '  ', day: '', time: '' })).toEqual({
      projectId: 'p',
      campaign: null,
      appointment: null,
    });
  });

  it('does not save a day without a time, or a time without a day', () => {
    expect(updateOf('p', start, { ...start, time: '' })).toBeNull();
    const none = formOf({ ...lead, appointmentAt: null }, zone);
    expect(updateOf('p', none, { ...none, day: '2026-12-02' })).toBeNull();
  });

  it('reads the field errors of the api, and only those it has words for', () => {
    const conflict = new ApiError('CONFLICT', 409, {
      details: { issues: [{ path: 'phone', code: 'phone_taken' }] },
    });
    expect(fieldErrors(conflict)).toEqual({ phone: 'phone_taken' });
    const other = new ApiError('VALIDATION', 422, {
      details: { issues: [{ path: 'name', code: 'too_big' }] },
    });
    expect(fieldErrors(other)).toBeNull();
    expect(fieldErrors(new Error('x'))).toBeNull();
  });

  it('knows which failures may still have saved', () => {
    expect(answerLost(new ApiError('INTERNAL', 0, { kind: 'network' }))).toBe(true);
    expect(answerLost(new ApiError('INTERNAL', 0, { kind: 'timeout' }))).toBe(true);
    expect(answerLost(new ApiError('INTERNAL', 502))).toBe(true);
    expect(answerLost(new ApiError('CONFLICT', 409))).toBe(false);
    expect(answerLost(new ApiError('RATE_LIMITED', 429))).toBe(false);
  });

  it('a lead read again shows what was sent, as the api writes it', () => {
    const body = {
      projectId: 'p',
      phone: '050 123 4567',
      email: 'Layla@Example.com',
      services: null,
      appointment: '2026-12-01T09:30',
    };
    expect(showsSent(body, lead, zone)).toBe(true);
    expect(showsSent({ projectId: 'p', phone: '050 999 9999' }, lead, zone)).toBe(false);
    expect(showsSent({ projectId: 'p', name: 'Other' }, lead, zone)).toBe(false);
    expect(showsSent({ projectId: 'p', campaign: null }, lead, zone)).toBe(false);
    expect(showsSent({ projectId: 'p', appointment: null }, lead, zone)).toBe(false);
  });

  // R3-2: the formats the api takes and writes as +971501234567.
  it.each([
    '+971 (0)50 123 4567',
    '+971 (050) 123-4567',
    '00971 (0)50 123 4567',
    '971501234567',
    '(050) 123-4567',
    '50 123 4567',
    '\u0660\u0665\u0660 \u0661\u0662\u0663 \u0664\u0665\u0666\u0667',
    '+\u06F9\u06F7\u06F1 \u06F5\u06F0 \u06F1\u06F2\u06F3 \u06F4\u06F5\u06F6\u06F7',
  ])('knows the saved phone when it was typed as %s', (typed) => {
    expect(showsSent({ projectId: 'p', phone: typed }, lead, zone)).toBe(true);
  });

  // V1-3: the api stores the number without its extension.
  it.each([
    '050 123 4567 ext 5',
    '050 123 4567 ext. 12#',
    '050 123 4567x5',
    '050 123 4567 Extension: 123.',
    '+971 50 123 4567;123',
    '050 123 4567,,9',
    '050 123 4567 #5',
    '050 123 4567 - 503#',
    '+971501234567;ext=7',
    '050 123 4567 \u0434\u043e\u0431 5',
    '\u0660\u0665\u0660 \u0661\u0662\u0663 \u0664\u0665\u0666\u0667 x\u0665',
  ])('knows the saved phone when it was typed as %s', (typed) => {
    expect(showsSent({ projectId: 'p', phone: typed }, lead, zone)).toBe(true);
  });

  it.each(['050 123 4568 ext 5', '050 123 4567 5', '050 123 4567#', '050 123 45 ext 67'])(
    'does not take %s for the saved number',
    (typed) => {
      expect(showsSent({ projectId: 'p', phone: typed }, lead, zone)).toBe(false);
    },
  );

  it('knows a Moroccan number typed without its country code', () => {
    const morocco = { ...lead, phone: '+212612345678' };
    expect(showsSent({ projectId: 'p', phone: '0612-345678' }, morocco, zone)).toBe(true);
  });

  it.each(['234567', '1234567', '501234567 8', '+1 501 234 567', '+501234567', '050 123 456'])(
    'does not take %s, a part or another number, for the saved one',
    (typed) => {
      expect(showsSent({ projectId: 'p', phone: typed }, lead, zone)).toBe(false);
    },
  );

  it('knows a time that the clocks skip, which the api stores an hour later', () => {
    // London, 29 March 2026: 01:00 becomes 02:00, so 01:30 is stored as the instant that reads 02:30.
    const stored = { ...lead, appointmentAt: '2026-03-29T01:30:00.000Z' };
    const sent = (appointment: string) => ({ projectId: 'p', appointment });
    expect(showsSent(sent('2026-03-29T01:30'), stored, 'Europe/London')).toBe(true);
    expect(showsSent(sent('2026-03-29T02:30'), stored, 'Europe/London')).toBe(true);
    expect(showsSent(sent('2026-03-29T03:30'), stored, 'Europe/London')).toBe(false);
  });
});
