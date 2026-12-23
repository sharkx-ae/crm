import { describe, expect, it } from 'vitest';
import type { CsvMapping } from '../../../contracts/csv.ts';
import { applyCsvMapping } from './mapping.ts';

const mapping: CsvMapping = {
  'First Name': 'firstName',
  'Last Name': 'lastName',
  Title: 'title',
  Email: 'email',
  Mobile: 'mobile',
  Phone: 'phone',
  'Corporate Phone': 'corporatePhone',
  'Company Name': 'company',
};

describe('applyCsvMapping', () => {
  it('joins first and last name, keeps the mobile, and puts the rest on the lead', () => {
    const mapped = applyCsvMapping(
      {
        'First Name': ' Chloé ',
        'Last Name': 'Martin',
        Title: 'Head of marketing',
        Email: 'chloe@example.com',
        Mobile: '+971501234567',
        Phone: '+97142345678',
        'Corporate Phone': '+97143456789',
        'Company Name': 'Acme Clinics',
      },
      mapping,
      'Dubai',
    );
    expect(mapped).toEqual({
      name: 'Chloé Martin',
      email: 'chloe@example.com',
      phone: '+971501234567',
      notes: [],
      custom: {
        Title: 'Head of marketing',
        'Company Name': 'Acme Clinics',
        Phone: '+97142345678',
        'Corporate Phone': '+97143456789',
      },
    });
  });

  it('falls back to phone, then corporate phone, skipping an invalid mobile', () => {
    const mapped = applyCsvMapping(
      { Mobile: '12', Phone: '', 'Corporate Phone': '+97143456789' },
      mapping,
      'Dubai',
    );
    expect(mapped.phone).toBe('+97143456789');
    expect(mapped.custom).toEqual({ Mobile: '12' });
  });

  it('never makes a shared corporate number the phone of a row that has an email', () => {
    const mapped = applyCsvMapping(
      { Email: 'a@acme.com', Mobile: '', 'Corporate Phone': '+97143456789' },
      mapping,
      'Dubai',
    );
    expect(mapped.phone).toBeUndefined();
    expect(mapped.custom).toEqual({ 'Corporate Phone': '+97143456789' });
  });

  it('keeps the first number when none is valid, and uses only one name part when the other is empty', () => {
    const mapped = applyCsvMapping({ 'Last Name': 'Haddad', Phone: '12' }, mapping, 'Dubai');
    expect(mapped.name).toBe('Haddad');
    expect(mapped.phone).toBe('12');
  });

  it('lets a full name column win over first and last name', () => {
    const mapped = applyCsvMapping(
      { Name: 'Omar Haddad', 'First Name': 'O', Notes: 'Saturday' },
      { ...mapping, Name: 'name', Notes: 'notes' },
      null,
    );
    expect(mapped.name).toBe('Omar Haddad');
    expect(mapped.notes).toEqual(['Notes: Saturday']);
  });
});
