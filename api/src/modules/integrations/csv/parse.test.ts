import { describe, expect, it } from 'vitest';
import { AppError } from '../../../lib/errors/index.ts';
import { parseCsv, suggestMapping } from './parse.ts';

const reason = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    return (err as AppError).details?.reason;
  }
  throw new Error('expected a throw');
};

describe('parseCsv', () => {
  it('strips a BOM and splits on semicolons when they win', () => {
    const parsed = parseCsv('\uFEFFname;phone\r\nليلى;+971501112233\r\n');
    expect(parsed.headers).toEqual(['name', 'phone']);
    expect(parsed.rows).toEqual([['ليلى', '+971501112233']]);
  });

  it('keeps commas inside quotes and does not execute formula cells', () => {
    const parsed = parseCsv('name,note\n"Ada, L.","=1+1"\n');
    expect(parsed.rows).toEqual([['Ada, L.', '=1+1']]);
  });

  it('rejects a duplicate header and a file past 10_000 data rows', () => {
    expect(reason(() => parseCsv('a,a\n1,2\n'))).toBe('duplicate_headers');
    const lines = ['name', ...Array.from({ length: 10_001 }, (_, i) => `n${i}`)];
    expect(reason(() => parseCsv(lines.join('\n')))).toBe('too_many_rows');
  });

  it('suggests the known headers and leaves the rest custom', () => {
    expect(suggestMapping(['Full Name', 'هاتف', 'e-mail', 'City'])).toEqual({
      'Full Name': 'name',
      هاتف: 'phone',
      'e-mail': 'email',
      City: 'custom',
    });
  });

  it('suggests the template columns', () => {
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
    });
  });
});
