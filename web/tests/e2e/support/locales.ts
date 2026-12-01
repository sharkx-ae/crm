import { withLocale } from '../../../src/lib/i18n/paths.ts';
import { ENABLED_LOCALES } from '../../../src/lib/i18n/routing.ts';

/** True while the locale is served. The AR screenshot loops are skipped, not deleted, until AR/FR come back (R2 D9). */
export const localeEnabled = (lang: string): boolean =>
  (ENABLED_LOCALES as readonly string[]).includes(lang);

/** A page path as the browser sees it: unprefixed in single-language mode, `/<lang>/...` when the locale is in the URL. */
export const at = (path: string, lang = 'en'): string => withLocale(path, lang);
