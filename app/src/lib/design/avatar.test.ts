import { describe, expect, it } from 'vitest';
import { colors } from '../../theme/theme.ts';
import { initials, personColor } from './avatar.ts';

// The expected values were produced by running web/src/lib/design/avatar.ts on the same input.
describe('initials (same letters as the web)', () => {
  it('takes the first letter or digit of the first two words, upper-cased', () => {
    expect(initials('Nova Skin')).toBe('NS');
    expect(initials('layla')).toBe('L');
    expect(initials('Omar  Al Said')).toBe('OA');
    expect(initials('Jean-Luc Picard')).toBe('JP');
    expect(initials('3M Co')).toBe('3C');
    expect(initials('أحمد علي')).toBe('أع');
  });

  it('gives digits for a phone number and "?" for nothing, exactly as the web does', () => {
    expect(initials('+971 50 123 4567')).toBe('95');
    expect(initials('  ')).toBe('?');
    expect(initials('')).toBe('?');
  });
});

describe('personColor (same circle as the web)', () => {
  it('is always the same colour for one id', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(personColor(id)).toBe(personColor(id));
  });

  it('picks Blue, Violet or Rose like the web for the same ids', () => {
    expect(personColor('00000000-0000-4000-8000-000000000001')).toBe(colors.yan.rose);
    expect(personColor('a')).toBe(colors.yan.violet);
    expect(personColor('b')).toBe(colors.yan.rose);
    expect(personColor('c')).toBe(colors.yan.blue);
  });
});
