import { LOCALE_IN_URL } from '../../contracts/common.ts';
import { routing } from './routing.ts';

/** `/login` normally; `/en/login` when the locale is back in the URL. The ONE place that spells the prefix. */
export const withLocale = (path: string, locale: string = routing.defaultLocale): string =>
  LOCALE_IN_URL ? `/${locale}${path === '/' ? '' : path}` : path;
