import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { AppError } from '../../../lib/errors/index.ts';
import { assertZipSafe, cellText, parseLeadFile } from './spreadsheet.ts';

const reason = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    return (err as AppError).details?.reason;
  }
  throw new Error('expected a throw');
};

function workbook(
  rows: unknown[][],
  bookType: XLSX.BookType = 'xlsx',
  extraSheet = false,
): Uint8Array {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Leads');
  if (extraSheet)
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ignored']]), 'Other');
  return new Uint8Array(XLSX.write(book, { type: 'buffer', bookType }) as Buffer);
}

/** A one-entry zip whose entry inflates to `size` zero bytes (declared honestly or not). */
function zipOf(size: number, declared = size): Uint8Array {
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const data = deflateRawSync(Buffer.alloc(size));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(declared, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(declared, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + name.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(cdOffset, 16);
  return new Uint8Array(Buffer.concat([local, name, data, central, name, end]));
}

describe('parseLeadFile', () => {
  it('reads the first sheet of an .xlsx, keeping phone digits and dates readable', () => {
    const parsed = parseLeadFile(
      workbook(
        [
          ['Customer', 'Tel', 'Signed up', 'Score'],
          ['Ada', 971501234567, new Date(Date.UTC(2026, 0, 2)), 4.5],
          [],
          ['Omar', '+971 52 123 4567', '', ''],
        ],
        'xlsx',
        true,
      ),
    );
    expect(parsed.headers).toEqual(['Customer', 'Tel', 'Signed up', 'Score']);
    expect(parsed.rows).toEqual([
      ['Ada', '971501234567', '2026-01-02', '4.5'],
      ['Omar', '+971 52 123 4567', '', ''],
    ]);
  });

  it('reads an old .xls (Excel 97) and an .ods', () => {
    for (const type of ['biff8', 'ods'] as const) {
      const parsed = parseLeadFile(
        workbook(
          [
            ['Name', 'Email'],
            ['Ada', 'ada@example.com'],
          ],
          type,
        ),
      );
      expect(parsed.rows, type).toEqual([['Ada', 'ada@example.com']]);
    }
  });

  it('reads CSV bytes as UTF-8 text, and still takes a string', () => {
    const bytes = new TextEncoder().encode('Name,Phone\nليلى,+971501112233\n');
    expect(parseLeadFile(bytes).rows).toEqual([['ليلى', '+971501112233']]);
    expect(parseLeadFile('Name,Phone\nAda,1\n').headers).toEqual(['Name', 'Phone']);
  });

  it('applies the same row limit to a workbook', () => {
    const rows = [
      ['Phone'],
      ...Array.from({ length: 10_001 }, (_, i) => [`+97150${1_000_000 + i}`]),
    ];
    expect(reason(() => parseLeadFile(workbook(rows)))).toBe('too_many_rows');
  });

  it('refuses a damaged workbook and an empty file', () => {
    const ole = new Uint8Array([
      0xd0,
      0xcf,
      0x11,
      0xe0,
      0xa1,
      0xb1,
      0x1a,
      0xe1,
      ...new Array(600).fill(0),
    ]);
    expect(reason(() => parseLeadFile(ole))).toBe('unreadable');
    expect(reason(() => parseLeadFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])))).toBe(
      'unreadable',
    );
    expect(reason(() => parseLeadFile(new Uint8Array()))).toBe('empty');
  });
});

describe('parseLeadFile on other exports (review fixes)', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it('reads an .xls that is really an HTML table, keeping leading zeros', () => {
    const html =
      '<html><body><table><tr><th>Name</th><th>Email</th><th>Mobile</th></tr>' +
      '<tr><td>Ada</td><td>ada@x.com</td><td>0501234567</td></tr></table></body></html>';
    const parsed = parseLeadFile(bytes(html));
    expect(parsed.headers).toEqual(['Name', 'Email', 'Mobile']);
    expect(parsed.rows).toEqual([['Ada', 'ada@x.com', '0501234567']]);
  });

  it('reads SpreadsheetML 2003 XML', () => {
    const parsed = parseLeadFile(workbook([['Name', 'Email'], ['Ada', 'ada@x.com']], 'xlml'));
    expect(parsed.rows).toEqual([['Ada', 'ada@x.com']]);
  });

  it('reads UTF-16 tab-separated text (Excel "Unicode text")', () => {
    const text = '\uFEFFName\tEmail\r\nليلى\tlayla@x.com\r\n';
    const le = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      le[i * 2] = text.charCodeAt(i) & 0xff;
      le[i * 2 + 1] = text.charCodeAt(i) >> 8;
    }
    const parsed = parseLeadFile(le);
    expect(parsed.headers).toEqual(['Name', 'Email']);
    expect(parsed.rows).toEqual([['ليلى', 'layla@x.com']]);
  });

  it('stops reading a huge sheet: data near the cut is refused, an empty tail is not', () => {
    const many = Array.from({ length: 26_000 }, (_, i) => [`Lead ${i}`, `l${i}@x.com`]);
    expect(reason(() => parseLeadFile(workbook([['Name', 'Email'], ...many])))).toBe(
      'too_many_rows',
    );
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Name', 'Email'],
      ['Ada', 'ada@x.com'],
    ]);
    sheet['!ref'] = 'A1:B40000';
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Leads');
    const file = new Uint8Array(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    expect(parseLeadFile(file).rows).toEqual([['Ada', 'ada@x.com']]);
  });
});

describe('assertZipSafe', () => {
  it('lets a normal workbook through', () => {
    expect(() => assertZipSafe(workbook([['Name'], ['Ada']]))).not.toThrow();
  });

  it('refuses a zip bomb, even when its declared size lies', () => {
    expect(reason(() => assertZipSafe(zipOf(70 * 1024 * 1024)))).toBe('file_too_large');
    expect(reason(() => assertZipSafe(zipOf(70 * 1024 * 1024, 1_000)))).toBe('file_too_large');
    expect(() => assertZipSafe(zipOf(1024))).not.toThrow();
  });
});

describe('cellText', () => {
  it('turns cell values into text', () => {
    expect(cellText(971501234567)).toBe('971501234567');
    expect(cellText(0.25)).toBe('0.25');
    expect(cellText(true)).toBe('true');
    expect(cellText(null)).toBe('');
    expect(cellText(new Date(Date.UTC(2026, 4, 1, 9, 30)))).toBe('2026-05-01 09:30:00');
  });
});
