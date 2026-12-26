import { describe, expect, it } from 'vitest';
import {
  activeNumberId,
  chosenIsGone,
  dotTone,
  numberName,
  rowsNameTheirNumber,
  showsPhoneUnderName,
} from './numbers.ts';

const A = { id: 'a', label: 'Sales', phoneE164: '+971500000001' };
const B = { id: 'b', label: null, phoneE164: '+971500000002' };
const C = { id: 'c', label: '  ', phoneE164: '+971500000003' };

describe('numberName', () => {
  it('uses the label, or the phone number when the label is missing or blank', () => {
    expect(numberName(A)).toBe('Sales');
    expect(numberName(B)).toBe('+971500000002');
    expect(numberName(C)).toBe('+971500000003');
  });

  it('shows the phone under the name only when the name is a label', () => {
    expect(showsPhoneUnderName(A)).toBe(true);
    expect(showsPhoneUnderName(B)).toBe(false);
  });
});

describe('dotTone (the words carry the state, the dot only adds to it)', () => {
  it('maps the four health states to the four tones of the spec', () => {
    expect(dotTone('connected')).toBe('blue');
    expect(dotTone('needs_attention')).toBe('rose');
    expect(dotTone('broken')).toBe('danger');
    expect(dotTone('not_connected')).toBe('faint');
  });
});

describe('the chosen number', () => {
  it('filters only by a number that still exists', () => {
    expect(activeNumberId('a', [A, B])).toBe('a');
    expect(activeNumberId('zzz', [A, B])).toBeUndefined();
    expect(activeNumberId(null, [A, B])).toBeUndefined();
  });

  it('knows a deleted number was chosen, so the button reads "Choose a number"', () => {
    expect(chosenIsGone('zzz', [A, B])).toBe(true);
    expect(chosenIsGone('a', [A, B])).toBe(false);
    expect(chosenIsGone(null, [A, B])).toBe(false);
  });

  it('rows name their number only for "All numbers" with more than one number', () => {
    expect(rowsNameTheirNumber(null, [A, B])).toBe(true);
    expect(rowsNameTheirNumber(null, [A])).toBe(false);
    expect(rowsNameTheirNumber('a', [A, B])).toBe(false);
  });
});
