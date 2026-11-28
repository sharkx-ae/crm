import { setRequestLocale } from 'next-intl/server';
import { StagesPanel } from '../../../../../../../components/pipeline/stages-panel.tsx';
import { getStages } from '../../../../../../../lib/data/pipeline.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

export default async function StagesPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('settings', projectId);
  const data = await getStages(projectId);
  return <StagesPanel projectId={projectId} stages={data.stages} />;
}
