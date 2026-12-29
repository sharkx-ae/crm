import { describe, expect, it } from 'vitest';
import { formatPhone } from './phone.ts';

// M24 S6: a WhatsApp number is grouped as the web writes numbers. The expected values are libphonenumber's international
// format (the one the api uses for leads and contacts) for invented numbers of the countries the app groups.
describe('formatPhone', () => {
  it.each([
    ['+971500000200', '+971 50 000 0200'],
    ['+97142345678', '+971 4 234 5678'],
    ['+966501234567', '+966 50 123 4567'],
    ['+97433123456', '+974 3312 3456'],
    ['+96550012345', '+965 500 12345'],
    ['+96892123456', '+968 9212 3456'],
    ['+97336001234', '+973 3600 1234'],
    ['+962790123456', '+962 7 9012 3456'],
    ['+96171123456', '+961 71 123 456'],
    ['+201001234567', '+20 10 01234567'],
    ['+919876543210', '+91 98765 43210'],
    ['+916001234567', '+91 60012 34567'],
    ['+917012345678', '+91 70123 45678'],
    ['+918801234567', '+91 88012 34567'],
    ['+212612345678', '+212 6 12 34 56 78'],
    ['+212700123456', '+212 7 00 12 34 56'],
    ['+212522123456', '+212 5 22 12 34 56'],
    ['+923012345678', '+92 301 2345678'],
    ['+447400123456', '+44 7400 123456'],
    ['+442079460000', '+44 20 7946 0000'],
    ['+33612345678', '+33 6 12 34 56 78'],
    ['+12015550123', '+1 201 555 0123'],
  ])('%s as %s', (e164, shown) => {
    expect(formatPhone(e164)).toBe(shown);
  });

  it('leaves a number of a country it does not group, or of an unknown shape, as it came', () => {
    // the last but two is an Indian landline (Bangalore), which is not written in fives
    for (const n of [
      '+4915123456789',
      '+9715',
      '+97150000020012',
      '+918023456789',
      'not a number',
      '',
    ])
      expect(formatPhone(n)).toBe(n);
  });
});
