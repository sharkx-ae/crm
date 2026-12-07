import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../../../components/ui/skeleton.tsx';

// First load of Reports: the range control and the two tables, at the height the page settles to.
export default async function ReportsLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-10 w-56" />
      <Skeleton className="h-4 w-40" />
      <div className="grid grid-cols-1 gap-6 wide:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-3">
            <Skeleton className="h-6 w-32" />
            <Card flush>
              <Skeleton className="h-10" />
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} className="mx-4 my-3 h-5" />
              ))}
            </Card>
          </div>
        ))}
      </div>
    </div>
  );
}
