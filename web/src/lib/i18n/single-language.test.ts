import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALE_IN_URL } from '../../contracts/common.ts';
import { withLocale } from './paths.ts';
import { ALL_LOCALES, dirOf, ENABLED_LOCALES, MULTI_LANGUAGE, routing } from './routing.ts';

const SRC = join(import.meta.dirname, '..', '..');
// Built in two parts so this file does not match its own search.
const NEEDLE = `/$${'{'}locale}`;
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

describe('single-language mode (R2)', () => {
  it('serves English only, with no locale in the URL', () => {
    expect(LOCALE_IN_URL).toBe(false);
    expect(MULTI_LANGUAGE).toBe(false);
    expect([...ENABLED_LOCALES]).toEqual(['en']);
    expect([...routing.locales]).toEqual(['en']);
    expect(withLocale('/clients')).toBe('/clients');
    expect(withLocale('/', 'ar')).toBe('/');
  });

  it('the parked AR/FR code is still alive', () => {
    expect([...ALL_LOCALES]).toEqual(['en', 'ar', 'fr']);
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('en')).toBe('ltr');
  });

  it('only paths.ts spells the locale prefix', () => {
    const offenders = walk(SRC)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('single-language.test.ts'))
      .filter((f) => !f.endsWith(`i18n${sep}paths.ts`))
      .filter((f) => readFileSync(f, 'utf8').includes(NEEDLE))
      .map((f) => relative(SRC, f));
    expect(offenders).toEqual([]);
  });
});
