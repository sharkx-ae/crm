import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LegalDocument } from '../../../../components/legal/legal-document.tsx';
import { legalSections } from '../../../../lib/legal.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal');
  return { title: t('terms.metaTitle') };
}

// Public: linked from the Meta app settings. No session, no tenant data.
export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('legal');
  const email = t('contact.email');
  return (
    <LegalDocument
      title={t('terms.title')}
      updated={t('common.updated', { date: t('terms.date') })}
      lead={t('terms.lead')}
      tocLabel={t('common.onThisPage')}
      sections={legalSections(t, 'terms', email)}
    />
  );
}
