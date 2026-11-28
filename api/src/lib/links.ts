import { LOCALE_IN_URL } from '../contracts/common.ts';

/** Absolute app link. The locale prefix follows contracts LOCALE_IN_URL, so web and api never disagree. */
export const appLink = (appUrl: string, locale: string, path: string): string =>
  `${appUrl.replace(/\/$/, '')}${LOCALE_IN_URL ? `/${locale}` : ''}${path}`;
