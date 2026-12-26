import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { BusinessTypeForm } from '../../../../../../../components/settings/business-type-form.tsx';
import { getProject } from '../../../../../../../lib/data/projects.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

// Client settings → Client type (R16, staff): B2B or B2C.
export default async function ClientTypePage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('settings', projectId);
  const project = await getProject(projectId);
  if (!project) notFound();
  return <BusinessTypeForm projectId={project.id} businessType={project.businessType} />;
}
