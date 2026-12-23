import { describe, expect, it } from 'vitest';
import { CSV_TEMPLATE, csvTemplateText, matchTemplate } from './csv-template.ts';

describe('csv template', () => {
  it('is a header row and two example rows, and matches itself', () => {
    const lines = csvTemplateText().trim().split('\r\n');
    expect(lines[0]).toBe(
      'First Name,Last Name,Title,Email,Mobile,Phone,Corporate Phone,Company Name,Notes',
    );
    expect(lines).toHaveLength(3);
    expect(matchTemplate(CSV_TEMPLATE.map((c) => c.header)).ok).toBe(true);
  });

  it('accepts any order, any case, a BOM on the first column, and columns left out', () => {
    const check = matchTemplate(['﻿mobile', 'FIRST NAME', ' company name ', 'corporate phone']);
    expect(check).toEqual({
      ok: true,
      mapping: {
        '﻿mobile': 'mobile',
        'FIRST NAME': 'firstName',
        ' company name ': 'company',
        'corporate phone': 'corporatePhone',
      },
    });
  });

  it('still accepts a file made from the earlier template', () => {
    expect(matchTemplate(['Name', 'Phone', 'Email', 'Notes'])).toEqual({
      ok: true,
      mapping: { Name: 'name', Phone: 'phone', Email: 'email', Notes: 'notes' },
    });
  });

  it('says what is extra, and when there is no email or phone column', () => {
    expect(matchTemplate(['First Name', 'Title', 'Campaign'])).toEqual({
      ok: false,
      noContact: true,
      extra: ['Campaign'],
      duplicate: [],
    });
  });

  it('refuses a column given twice', () => {
    const check = matchTemplate(['First Name', 'Phone', 'Email', 'phone']);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.duplicate).toEqual(['Phone']);
  });
});
