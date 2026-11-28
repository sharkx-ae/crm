import { defineRouting } from 'next-intl/routing';
import { LOCALE_IN_URL } from '../../contracts/common.ts';

// Every locale the product supports. AR/FR are built-but-off (F2.6 parked 2026-11-28).
export const ALL_LOCALES = ['en', 'ar', 'fr'] as const;

// ─── SINGLE-LANGUAGE SWITCH ────────────────────────────────────────────────
// To bring Arabic and French back (see docs/specs/R2 §6):
//   1. ENABLED_LOCALES = ALL_LOCALES
//   2. LOCALE_IN_URL = true in api/src/contracts/common.ts, then sync-contracts
//   3. fill messages/{ar,fr}/*.json (spec F2c)
export const ENABLED_LOCALES = ['en'] as const satisfies readonly (typeof ALL_LOCALES)[number][];
export const MULTI_LANGUAGE = ENABLED_LOCALES.length > 1;
// ───────────────────────────────────────────────────────────────────────────

export const routing = defineRouting({
  locales: ENABLED_LOCALES,
  defaultLocale: 'en',
  localePrefix: LOCALE_IN_URL ? 'always' : 'never',
  localeDetection: LOCALE_IN_URL,
});

export type Locale = (typeof ALL_LOCALES)[number]; // the full union stays: format.ts, dirOf, the api enum

export const rtlLocales: readonly Locale[] = ['ar'];
export const dirOf = (locale: Locale): 'rtl' | 'ltr' =>
  rtlLocales.includes(locale) ? 'rtl' : 'ltr';
