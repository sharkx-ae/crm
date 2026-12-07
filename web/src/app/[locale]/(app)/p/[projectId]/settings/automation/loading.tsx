import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../../../../components/ui/skeleton.tsx';

// First load of Automation: the card's heading, the switch and the minutes field.
export default async function AutomationLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t('loading')}</span>
      <div className="flex flex-col gap-4">
        <Card>
          <Skeleton className="mb-2 h-6 w-40" />
          <Skeleton className="mb-5 h-4 w-full max-w-md" />
          <Skeleton className="mb-4 h-6 w-48" />
          <Skeleton className="h-10 w-full max-w-md" />
        </Card>
        <Card>
          <Skeleton className="mb-4 h-6 w-24" />
          <Skeleton className="mb-3 h-10 w-full max-w-md" />
          <Skeleton className="mb-3 h-10 w-full max-w-md" />
          <Skeleton className="h-4 w-32" />
        </Card>
      </div>
    </div>
  );
}
