import { useRouter } from 'expo-router';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { reportsStore, useReportsStore } from '../lib/data/reports-store.ts';
import { t } from '../lib/i18n/index.ts';
import { chooseSort, DIM_SORT_KEYS, type DimSortKey, NO_SORT } from '../lib/reports/dimensions.ts';
import { RequireSession } from '../lib/session/require-session.tsx';

// "Sort by" for the breakdown cards (M18 S1): one choice, and a second tap on it turns the order round. No sort keeps
// the api's order (most leads first), which is how the cards open.
function SortSheet() {
  const router = useRouter();
  const { sort } = useReportsStore();
  const shown = sort.sort || 'leads';
  const dirOf = (key: DimSortKey) => {
    // The default order is Leads, high to low.
    const dir = sort.sort === '' ? 'desc' : sort.dir;
    if (key === 'name') return dir === 'asc' ? t('reports.dim.az') : t('reports.dim.za');
    return dir === 'asc' ? t('reports.dim.asc') : t('reports.dim.desc');
  };
  return (
    <SheetContent
      title={t('reports.dim.sortTitle')}
      footer={
        <Button variant="primary" label={t('reports.custom.done')} onPress={() => router.back()} />
      }
    >
      {DIM_SORT_KEYS.map((key) => (
        <OptionRow
          key={key}
          title={t(`reports.col.${key}`)}
          hint={shown === key ? dirOf(key) : undefined}
          selected={shown === key}
          onPress={() => reportsStore.setSort(chooseSort(sort, key))}
        />
      ))}
      {sort.sort !== '' ? (
        <Button label={t('reports.dim.reset')} onPress={() => reportsStore.setSort(NO_SORT)} />
      ) : null}
    </SheetContent>
  );
}

export default function ReportsSortRoute() {
  return (
    <RequireSession>
      <SortSheet />
    </RequireSession>
  );
}
