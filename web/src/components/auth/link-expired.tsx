import { getLocale, getTranslations } from 'next-intl/server';
import { withLocale } from '../../lib/i18n/paths.ts';
import { StatusPanel } from './status-panel.tsx';

// One page for an expired, used or forged invite or reset link: it never says which.
export async function LinkExpired() {
  const [t, locale] = await Promise.all([getTranslations('auth.expired'), getLocale()]);
  return (
    <StatusPanel
      title={t('title')}
      body={t('body')}
      cta={{ href: withLocale(`/login`, locale), label: t('cta') }}
    />
  );
}
