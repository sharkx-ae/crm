import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicHome } from '../../components/home/public-home.tsx';
import { withLocale } from '../../lib/i18n/paths.ts';
import { getSession, landingPath } from '../../lib/session.ts';

export async function generateMetadata() {
  const t = await getTranslations('legal.home');
  return { title: t('metaTitle'), description: t('metaDescription') };
}

// The home address: a signed-in visitor goes where their role lands (F1c landing rule), a visitor in the code step
// goes to /code, and anyone else sees the public home (docs/specs/public-home.md).
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await getSession();
  if (me?.stage === 'active') redirect(landingPath(me, locale));
  if (me) redirect(withLocale('/code', locale));
  return <PublicHome />;
}
