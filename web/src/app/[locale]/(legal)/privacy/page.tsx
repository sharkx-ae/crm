import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LegalDocument } from '../../../../components/legal/legal-document.tsx';
import { legalSections } from '../../../../lib/legal.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal');
  return { title: t('privacy.metaTitle') };
}

// Public: Meta and Google read this page to check what the portal does with data. No session, no tenant data.
export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('legal');
  const email = t('contact.email');
  return (
    <LegalDocument
      title={t('privacy.title')}
      updated={t('common.updated', { date: t('privacy.date') })}
      lead={t('privacy.lead')}
      tocLabel={t('common.onThisPage')}
      sections={legalSections(t, 'privacy', email)}
    />
  );
}
