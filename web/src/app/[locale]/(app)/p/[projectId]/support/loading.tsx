import { getTranslations } from 'next-intl/server';
import { Card } from '../../../../../../components/ui/card.tsx';
import { Skeleton } from '../../../../../../components/ui/skeleton.tsx';

export default async function SupportLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">{t('loading')}</span>
      <Card flush>
        <Skeleton className="mx-4 mt-5 mb-4 h-10 rail:mx-6" />
        <div className="flex flex-col gap-3 ps-4 pe-4 pb-6 rail:ps-6 rail:pe-6">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      </Card>
    </div>
  );
}
