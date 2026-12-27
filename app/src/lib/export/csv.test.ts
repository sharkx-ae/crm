import { describe, expect, it } from 'vitest';
import * as web from '../../../../web/src/lib/csv.ts';
import { clientSlug, csvField, type LeadCsvLabels, leadsCsv, toCsv } from './csv.ts';

const labels: LeadCsvLabels = {
  name: 'Name',
  phone: 'Phone',
  email: 'Email',
  source: 'Source',
  campaign: 'Campaign',
  status: 'Status',
  reason: 'Reason',
  owner: 'Owner',
  received: 'Received',
};
const utc = '2026-11-25T00:00:00.000Z';
const row = {
  name: 'Sara Noor',
  phone: '+971501112233',
  email: 'sara@example.com',
  source: 'meta',
  campaign: 'Spring',
  status: 'mql',
  reason: null,
  receivedAt: '2026-11-25T04:00:00.000+04:00',
  ownerName: 'Aisha Rahman',
};

describe('csvField (the formula guard)', () => {
  it('quotes commas, quotes and line breaks, and doubles an embedded quote', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('Doe, Jane')).toBe('"Doe, Jane"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line1\nline2')).toBe('"line1\nline2"');
    expect(csvField('line1\r\nline2')).toBe('"line1\r\nline2"');
  });

  it('prefixes a leading = + - @ tab, line break, | or wide = so a spreadsheet does not run it', () => {
    expect(csvField('=cmd')).toBe("'=cmd");
    expect(csvField('+971501112233')).toBe('+971501112233'); // a real phone is not a formula
    expect(csvField('+971 50 1112233')).toBe("'+971 50 1112233");
    expect(csvField('+1+1')).toBe("'+1+1");
    expect(csvField('-1')).toBe("'-1");
    expect(csvField('@sum')).toBe("'@sum");
    expect(csvField('\thidden')).toBe("'\thidden");
    expect(csvField('\rhidden')).toBe(`"'\rhidden"`);
    expect(csvField('|cmd')).toBe("'|cmd");
    expect(csvField('\uFF1Dcmd')).toBe("'\uFF1Dcmd");
    expect(csvField('=1,2')).toBe(`"'=1,2"`);
  });

  it('guards a name that starts with = and leaves one in Arabic as it is', () => {
    expect(csvField('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvField('سارة الأحمد')).toBe('سارة الأحمد');
    expect(csvField('=سارة')).toBe("'=سارة");
  });
});

describe('toCsv and the leads file', () => {
  it('joins cells with commas and rows with CRLF, with a trailing break', () => {
    expect(
      toCsv([
        ['A', 'B'],
        ['1', '2'],
      ]),
    ).toBe('A,B\r\n1,2\r\n');
  });

  it('has the web headers, Owner before Received, and Received in ISO UTC', () => {
    const csv = leadsCsv(labels, [{ ...row, receivedAt: utc }]);
    const [header, body] = csv.trimEnd().split('\r\n');
    expect(header).toBe('Name,Phone,Email,Source,Campaign,Status,Reason,Owner,Received');
    expect(body?.endsWith(`,Aisha Rahman,${utc}`)).toBe(true);
    expect(leadsCsv(labels, [row])).toContain(utc);
  });

  it("is the web's file for the same rows, tricky names included", () => {
    const tricky = [
      row,
      { ...row, name: '=cmd|calc', phone: '+1+1', email: null, campaign: 'a,b' },
      { ...row, name: 'سارة', reason: 'say "no"', ownerName: null },
      { ...row, name: '\uFF1Dwide', phone: null },
    ];
    // The web's own library, run on the same rows: the two files must be the same, byte for byte.
    expect(leadsCsv(labels, tricky)).toBe(web.leadsCsv(labels, tricky));
    for (const v of ['=x', '+971501112233', '+1+1', '\uFF1Dx', '|x', '\tx', 'a,b', 'سارة'])
      expect(csvField(v), v).toBe(web.csvField(v));
    expect(leadsCsv(labels, tricky).split('\r\n')).toHaveLength(tricky.length + 2);
  });
});

describe('clientSlug', () => {
  it('keeps letters and digits and turns the rest into single hyphens', () => {
    expect(clientSlug('Lumière Aesthetics')).toBe('Lumi-re-Aesthetics');
    expect(clientSlug('---')).toBe('client');
  });
});
