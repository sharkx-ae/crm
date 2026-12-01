import { describe, expect, it } from 'vitest';
import { CSV_TEMPLATE, csvTemplateText, matchTemplate } from './csv-template.ts';

describe('csv template', () => {
  it('is a header row and two example rows, and matches itself', () => {
    const lines = csvTemplateText().trim().split('\r\n');
    expect(lines[0]).toBe('Name,Phone,Email,Notes');
    expect(lines).toHaveLength(3);
    expect(matchTemplate(CSV_TEMPLATE.map((c) => c.header)).ok).toBe(true);
  });

  it('accepts any order, any case, and a BOM on the first column', () => {
    const check = matchTemplate(['﻿phone', 'NAME', ' email ', 'notes']);
    expect(check).toEqual({
      ok: true,
      mapping: { '﻿phone': 'phone', NAME: 'name', ' email ': 'email', notes: 'notes' },
    });
  });

  it('says what is missing and what is extra', () => {
    expect(matchTemplate(['Name', 'Phone', 'Campaign'])).toEqual({
      ok: false,
      missing: ['Email', 'Notes'],
      extra: ['Campaign'],
      duplicate: [],
    });
  });

  it('refuses a column given twice', () => {
    const check = matchTemplate(['Name', 'Phone', 'Email', 'Notes', 'phone']);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.duplicate).toEqual(['Phone']);
  });
});
