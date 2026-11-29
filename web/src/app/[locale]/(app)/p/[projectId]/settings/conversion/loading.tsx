import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../../../../components/ui/skeleton.tsx';

// First load of the Conversion feedback log: a heading and a few rows, announced once for screen readers.
export default async function ConversionLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t('loading')}</span>
      <Card>
        <Skeleton className="mb-4 h-6 w-56" />
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      </Card>
    </div>
  );
}
