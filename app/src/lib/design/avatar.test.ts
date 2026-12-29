import { describe, expect, it } from 'vitest';
import { contrast } from '../../theme/contrast.ts';
import { themes } from '../../theme/theme.ts';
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
  const { dark, light } = themes;
  const ids = ['00000000-0000-4000-8000-000000000001', 'a', 'b', 'c'];

  it('is always the same colour for one id', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(personColor(id, dark)).toEqual(personColor(id, dark));
  });

  it('picks Blue, Violet or Rose in Dark, like the web for the same ids', () => {
    expect(ids.map((id) => personColor(id, dark).fill)).toEqual([
      dark.yan.rose,
      dark.yan.violet,
      dark.yan.rose,
      dark.yan.blue,
    ]);
  });

  it('puts Indigo where Rose was in Light: Rose is never on a light panel (M24 S1)', () => {
    expect(ids.map((id) => personColor(id, light).fill)).toEqual([
      light.yan.indigo,
      light.yan.violet,
      light.yan.indigo,
      light.yan.blue,
    ]);
  });

  it('keeps the letters readable on every circle in both themes', () => {
    for (const theme of [dark, light]) {
      for (const id of ids) {
        const { fill, ink } = personColor(id, theme);
        expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
