import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { withFallback } from './merge.ts';
import { routing } from './routing.ts';

// One catalog per module: messages/<locale>/<module>.json. Add the module name here when its file exists.
// Messages are namespaced by module: t('common.hello') or getTranslations('common').
export const MESSAGE_MODULES = [
  'legal',
  'common',
  'ui',
  'shell',
  'auth',
  'errors',
  'leads',
  'contacts',
  'projects',
  'team',
  'audit',
  'reports',
  'integrations',
  'pipeline',
  'tasks',
  'tickets',
  'qualification',
  'automation',
  'conversion',
  'inbox',
  'tour',
] as const;

export type MessageModule = (typeof MESSAGE_MODULES)[number];

// Shell/shared modules sent by the root `[locale]/layout.tsx`. Feature routes scope their own via `<ScopedMessages>`.
export const SHELL_MODULES = [
  'common',
  'ui',
  'shell',
  'errors',
  'tour',
] as const satisfies readonly MessageModule[];

// The full set of modules that client components may request across all routes.
export const CLIENT_MODULES = [
  'common',
  'ui',
  'shell',
  'auth',
  'errors',
  'leads',
  'contacts',
  'projects',
  'team',
  'audit',
  'reports',
  'integrations',
  'pipeline',
  'tasks',
  'tickets',
  'qualification',
  'automation',
  'inbox',
  'conversion',
  'tour',
] as const;

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const load = async (loc: string, m: string) =>
    (await import(`../../../messages/${loc}/${m}.json`)).default;
  // A module or key missing for this locale falls back to English (AR/FR arrive in the D18 batch).
  const entries = await Promise.all(
    MESSAGE_MODULES.map(async (m) => {
      const en = await load('en', m);
      if (locale === 'en') return [m, en] as const;
      const own = await load(locale, m).catch(() => ({}));
      return [m, withFallback(en, own)] as const;
    }),
  );
  return { locale, messages: Object.fromEntries(entries) };
});
