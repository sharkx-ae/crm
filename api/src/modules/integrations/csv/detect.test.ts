import { describe, expect, it } from 'vitest';
import { hasContactColumn, normaliseHeader, suggestMapping } from './detect.ts';

describe('suggestMapping', () => {
  it('suggests the known headers and leaves the rest custom', () => {
    expect(suggestMapping(['Full Name', 'هاتف', 'e-mail', 'City'])).toEqual({
      'Full Name': 'name',
      هاتف: 'phone',
      'e-mail': 'email',
      City: 'custom',
    });
  });

  it('maps the template columns', () => {
    expect(
      suggestMapping([
        'First Name',
        'Last Name',
        'Title',
        'Email',
        'Mobile',
        'Phone',
        'Corporate Phone',
        'Company Name',
        'Notes',
      ]),
    ).toEqual({
      'First Name': 'firstName',
      'Last Name': 'lastName',
      Title: 'title',
      Email: 'email',
      Mobile: 'mobile',
      Phone: 'phone',
      'Corporate Phone': 'corporatePhone',
      'Company Name': 'company',
      Notes: 'notes',
    });
  });

  it('reads headers from other tools: separators, case and Arabic', () => {
    expect(
      suggestMapping([
        'CUSTOMER_NAME',
        'Email Address',
        'WhatsApp Number',
        'Office Phone',
        'Organization Name',
        'Job Title',
        'رقم الجوال',
        'اسم الشركة',
      ]),
    ).toEqual({
      CUSTOMER_NAME: 'name',
      'Email Address': 'email',
      'WhatsApp Number': 'mobile',
      'Office Phone': 'corporatePhone',
      'Organization Name': 'company',
      'Job Title': 'title',
      'رقم الجوال': 'mobile',
      'اسم الشركة': 'company',
    });
  });

  it('keeps fields that only sound like a name or a phone as extra fields', () => {
    const headers = [
      'Campaign Name',
      'Phone Verified',
      'Lead ID',
      'Company Size',
      'Contact Email Opt-in',
    ];
    const rows = [['Spring', 'yes', '1234567890', '50', 'TRUE']];
    expect(suggestMapping(headers, rows)).toEqual({
      'Campaign Name': 'custom',
      'Phone Verified': 'custom',
      'Lead ID': 'custom',
      'Company Size': 'custom',
      'Contact Email Opt-in': 'custom',
    });
  });

  it('finds the email and the phone from the values when the headers say nothing', () => {
    const headers = ['Who', 'Reach', 'Contact', 'Order ID'];
    const rows = [
      ['Ada', 'ada@example.com', '+971 50 123 4567', '100234567'],
      ['Omar', 'omar@example.com', '050-123-4568', '100234568'],
    ];
    expect(suggestMapping(headers, rows)).toEqual({
      Who: 'custom',
      Reach: 'email',
      Contact: 'phone',
      'Order ID': 'custom',
    });
  });

  it('keeps one name and one email column; the second of each stays an extra field', () => {
    const mapping = suggestMapping(
      ['Name', 'Email', 'Full Name', 'Alt Email'],
      [['A', 'a@x.io', 'B', 'b@x.io']],
    );
    expect(mapping).toEqual({
      Name: 'name',
      Email: 'email',
      'Full Name': 'custom',
      'Alt Email': 'custom',
    });
  });

  it('lets several phone columns through (the import picks one)', () => {
    expect(suggestMapping(['Phone', 'Phone (2)'], [['+971501234567', '+971501234568']])).toEqual({
      Phone: 'phone',
      'Phone (2)': 'phone',
    });
  });

  it('normalises headers and says whether anyone can be reached', () => {
    expect(normaliseHeader('\uFEFF  E-Mail_Address* ')).toBe('e mail address');
    expect(hasContactColumn({ Who: 'name', City: 'custom' })).toBe(false);
    expect(hasContactColumn({ Who: 'name', Tel: 'phone' })).toBe(true);
  });
});

describe('suggestMapping on values that only look like phones (review fixes)', () => {
  it('does not take a date column as the phone', () => {
    const rows = [
      ['ada@x.com', '2026-12-23', '23/12/2026'],
      ['omar@x.com', '2026-12-24', '24/12/2026'],
    ];
    expect(suggestMapping(['Email', 'Created', 'Joined'], rows)).toEqual({
      Email: 'email',
      Created: 'custom',
      Joined: 'custom',
    });
    expect(hasContactColumn(suggestMapping(['Name', 'Submitted'], [['Ada', '2026-12-23']]))).toBe(
      false,
    );
  });

  it('checks the values of a vague exact header such as Number', () => {
    const rows = [
      ['1', 'Ada', '+971501112233'],
      ['2', 'Omar', '+971521234567'],
    ];
    expect(suggestMapping(['Number', 'Name', ''], rows)).toEqual({
      Number: 'custom',
      Name: 'name',
      '': 'phone',
    });
    expect(suggestMapping(['رقم'], [['+971501112233']])).toEqual({ رقم: 'phone' });
  });
});
