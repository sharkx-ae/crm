import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, otherTheme, parseTheme, THEME_COOKIE, themeAttr } from './theme.ts';

describe('theme', () => {
  it('is dark until light is chosen, and ignores anything else in the cookie', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(parseTheme(undefined)).toBe('dark');
    expect(parseTheme(null)).toBe('dark');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('LIGHT')).toBe('dark');
    expect(parseTheme('<script>')).toBe('dark');
  });

  it('maps to the selectors of yan-theme.css and flips between the two', () => {
    expect(themeAttr('dark')).toBe('yan-dark');
    expect(themeAttr('light')).toBe('yan-light');
    expect(otherTheme('dark')).toBe('light');
    expect(otherTheme('light')).toBe('dark');
  });

  it('uses its own preference cookie, never a session or device cookie', () => {
    expect(THEME_COOKIE).toBe('yan_theme');
    expect(THEME_COOKIE).not.toMatch(/session|device/);
  });
});
