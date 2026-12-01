import { setRequestLocale } from 'next-intl/server';
import { Board } from '../../../../../../components/pipeline/board.tsx';
import { getBoard } from '../../../../../../lib/data/pipeline.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';

export default async function PipelinePage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('pipeline', projectId);
  const board = await getBoard(projectId);
  return <Board projectId={projectId} columns={board.columns} />;
}
