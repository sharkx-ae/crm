import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../components/ui/skeleton.tsx';

// First load of the audit log: the filter row and a few rows, announced once.
export default async function AuditLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">{t('loading')}</span>
      <Card flush fill>
        <div className="flex flex-wrap gap-3 px-4 py-3 rail:px-6 rail:py-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[34px] w-[9.5rem]" />
          ))}
        </div>
        <div className="flex flex-col gap-3 px-4 py-4 rail:px-6">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      </Card>
    </div>
  );
}
