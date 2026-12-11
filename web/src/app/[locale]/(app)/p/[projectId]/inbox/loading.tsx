import { getTranslations } from 'next-intl/server';
import { Skeleton } from '../../../../../../components/ui/skeleton.tsx';

// Three-pane skeleton for the inbox first paint.
export default async function InboxLoading() {
  const t = await getTranslations('ui');
  return (
    <div role="status" aria-busy="true" className="flex min-h-0 flex-1 flex-col gap-4">
      <span className="sr-only">{t('loading')}</span>
      <div className="grid min-h-[480px] flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden rounded-card border border-role-line bg-role-panel shadow-sx rail:grid-cols-[340px_minmax(0,1fr)] wide:grid-cols-[340px_minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-3 border-role-line p-4 rail:border-e">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-9 w-full" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
        <div className="hidden flex-col gap-3 border-role-line p-4 rail:flex wide:border-e">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-24 w-3/4 self-start" />
          <Skeleton className="h-16 w-2/3 self-end" />
          <Skeleton className="h-20 w-3/4 self-start" />
        </div>
        <div className="hidden flex-col gap-3 p-4 wide:flex">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
