'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';

const RANGES = ['7', '30', '90'] as const;
export type RangeTab = (typeof RANGES)[number];

/** 7 / 30 / 90. The address holds the choice, so a refresh keeps it. */
/** `value` is '' while a custom date range is on (no tab is selected). Picking a tab drops the dates, keeps the source. */
export function RangeTabs({ value }: { value: RangeTab | '' }) {
  const t = useTranslations('reports.breakdown');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const pick = (next: string) => {
    const query = new URLSearchParams(params.toString());
    query.delete('from');
    query.delete('to');
    query.set('range', next);
    router.replace(`${pathname}?${query}`);
  };
  return (
    <Tabs value={value} onValueChange={pick}>
      <TabsList label={t('rangeLabel')}>
        {RANGES.map((range) => (
          <TabsTrigger key={range} value={range}>
            {t(`days.${range}`)}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsPanel value={value || RANGES[0]}>{null}</TabsPanel>
    </Tabs>
  );
}
