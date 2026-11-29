import { setRequestLocale } from 'next-intl/server';
import { QualificationForm } from '../../../../../../../components/settings/qualification-form.tsx';
import { getQualification } from '../../../../../../../lib/data/qualification.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

// Client settings → Lead qualification (F10b, staff). The client reads these in the lead drawer.
export default async function QualificationPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('settings', projectId);
  const settings = await getQualification(projectId);
  return <QualificationForm projectId={projectId} initial={settings} />;
}
