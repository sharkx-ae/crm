import { describe, expect, it } from 'vitest';
import { AppError } from '../../../lib/errors/index.ts';
import { parseCsv } from './parse.ts';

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

  it('names blank and repeated headers instead of refusing the file', () => {
    const parsed = parseCsv('Phone,,phone,Name\n1,2,3,Ada\n');
    expect(parsed.headers).toEqual(['Phone', 'Column 2', 'phone (2)', 'Name']);
    expect(parsed.rows).toEqual([['1', '2', '3', 'Ada']]);
  });

  it('skips blank rows above the header and drops trailing empty columns', () => {
    const parsed = parseCsv('\n,,,\nName,Email,,,\nAda,ada@example.com,,,\n,,,,\n');
    expect(parsed.headers).toEqual(['Name', 'Email']);
    expect(parsed.rows).toEqual([['Ada', 'ada@example.com']]);
  });

  it('skips a title row above the real header', () => {
    const parsed = parseCsv('Leads export December\n\nName,Email,Phone\nAda,ada@example.com,+971501112233\n');
    expect(parsed.headers).toEqual(['Name', 'Email', 'Phone']);
    expect(parsed.rows).toEqual([['Ada', 'ada@example.com', '+971501112233']]);
  });

  it('keeps a one-column file whose header is its only cell', () => {
    expect(parseCsv('Phone\n+971501112233\n').headers).toEqual(['Phone']);
  });

  it('keeps a header that names only some of its columns', () => {
    const parsed = parseCsv('Name,,,,Email,\nAda,x,y,z,ada@example.com,w\n');
    expect(parsed.headers).toEqual(['Name', 'Column 2', 'Column 3', 'Column 4', 'Email', 'Column 6']);
    expect(parsed.rows).toHaveLength(1);
  });

  it('keeps a value under a column with no header', () => {
    const parsed = parseCsv('Name\nAda,+971501112233\n');
    expect(parsed.headers).toEqual(['Name', 'Column 2']);
    expect(parsed.rows).toEqual([['Ada', '+971501112233']]);
  });

  it('refuses a file past 10_000 data rows, more than 50 real columns, or nothing in it', () => {
    const lines = ['name', ...Array.from({ length: 10_001 }, (_, i) => `n${i}`)];
    expect(reason(() => parseCsv(lines.join('\n')))).toBe('too_many_rows');
    const wide = Array.from({ length: 51 }, (_, i) => `c${i}`).join(',');
    expect(reason(() => parseCsv(`${wide}\n${wide}\n`))).toBe('too_many_columns');
    expect(reason(() => parseCsv('Name,Email\n'))).toBe('empty');
    expect(reason(() => parseCsv('  \n'))).toBe('empty');
  });
});
