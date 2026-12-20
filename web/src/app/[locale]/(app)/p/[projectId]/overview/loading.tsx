import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../../../components/ui/skeleton.tsx';

// First load of the Overview: the same grid as the screen (R13), so nothing jumps. KPI tiles two to a row on a phone,
// three on a tablet, one row from 1100px; then the chart, the stage and source panels and the recent leads, in the
// screen's own columns (two from 640px, 2 of 3 for the chart from 1100px).
export default async function OverviewLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3 rail:gap-4">
      <span className="sr-only">{t('loading')}</span>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 rail:gap-4 wide:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-[112px]" />
        ))}
      </div>
      <Skeleton className="h-[72px]" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rail:gap-4 wide:grid-cols-3">
        <Card className="sm:col-span-2 wide:row-span-2">
          <Skeleton className="mb-3 h-6 w-40" />
          <Skeleton className="h-[260px]" />
        </Card>
        <Card>
          <Skeleton className="mb-3 h-6 w-32" />
          <Skeleton className="h-[140px]" />
        </Card>
        <Card>
          <Skeleton className="mb-3 h-6 w-32" />
          <Skeleton className="h-[140px]" />
        </Card>
        <Card className="sm:col-span-2 wide:col-span-3">
          <Skeleton className="mb-3 h-6 w-40" />
          <Skeleton className="h-[220px]" />
        </Card>
      </div>
    </div>
  );
}
