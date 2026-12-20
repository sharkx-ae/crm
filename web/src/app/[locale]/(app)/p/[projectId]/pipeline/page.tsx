import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../../../components/i18n/scoped-messages.tsx';
import { Board } from '../../../../../../components/pipeline/board.tsx';
import { PipelineFilters } from '../../../../../../components/pipeline/pipeline-filters.tsx';
import { boardQuery } from '../../../../../../contracts/pipeline.ts';
import { getBoard } from '../../../../../../lib/data/pipeline.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';

export default async function PipelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('pipeline', projectId);
  // The address holds the filters (?from&to&source&status). A value the contract refuses is dropped, never an error page.
  const raw = await searchParams;
  const one = (key: string) => {
    const v = raw[key];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  const parsed = boardQuery.safeParse({
    from: one('from'),
    to: one('to'),
    source: one('source'),
    status: one('status'),
  });
  const [from, to, source, status] = [one('from'), one('to'), one('source'), one('status')];
  const board = await getBoard(projectId, parsed.success ? parsed.data : {});
  return (
    <ScopedMessages modules={['pipeline', 'leads']}>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <PipelineFilters />
        <Board
          projectId={projectId}
          columns={board.columns}
          filtered={Boolean(from || to || source || status)}
        />
      </div>
    </ScopedMessages>
  );
}
