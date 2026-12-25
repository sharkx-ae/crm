import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../../../components/ui/skeleton.tsx';

export default async function PipelineLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true" className="flex flex-1 gap-4 overflow-hidden">
      <span className="sr-only">{t('loading')}</span>
      {[0, 1, 2, 3].map((col) => (
        <Card
          key={col}
          className="w-full flex-none sm:w-[calc((100%-1rem)/2)] sm:min-w-[280px] wide:w-auto wide:min-w-[280px] wide:flex-1 wide:basis-0"
        >
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </div>
        </Card>
      ))}
    </div>
  );
}
