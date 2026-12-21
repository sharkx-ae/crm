import { getTranslations } from 'next-intl/server';

// The page redirects. This only covers the moment before that redirect.
export default async function AutomationLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}
