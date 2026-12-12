'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { leadStatus, source as sourceEnum } from '../../contracts/common.ts';
import { NO_CAMPAIGN } from '../../contracts/reports.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';

const TABS = ['7', '15', '30', '90', 'custom'] as const;
export type RangeTab = (typeof TABS)[number];
const FILTERS = ['source', 'status', 'campaign'] as const;
/** The api takes at most 365 days between the two dates. The pickers keep the pair inside it. */
const shift = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 864e5).toISOString().slice(0, 10);

/**
 * The Reports filter line: 7 / 15 / 30 / 90 days or a custom range (two dates appear), then source (the platform),
 * lead status and campaign. The address holds every choice, so a reload or a shared link keeps the view.
 */
export function ReportFilters({ tab, campaigns }: { tab: RangeTab; campaigns: string[] }) {
  const t = useTranslations('reports.filters');
  const tDays = useTranslations('reports.breakdown.days');
  const tSource = useTranslations('common.source');
  const tStatus = useTranslations('common.status');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const get = (key: string) => params.get(key) ?? '';
  const from = get('from');
  const to = get('to');
  const active = FILTERS.some((k) => get(k) !== '') || (tab === 'custom' && (from || to));

  const go = (next: URLSearchParams) => {
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const edit = (change: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    go(next);
  };
  const pick = (value: string) =>
    edit(value === 'custom' ? { range: 'custom' } : { range: value, from: '', to: '' });
  const known = get('campaign');

  return (
    <search aria-label={t('label')} className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <Tabs value={tab} onValueChange={pick}>
        <TabsList label={t('rangeLabel')}>
          {TABS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {value === 'custom' ? t('custom') : tDays(value)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsPanel value={tab}>{null}</TabsPanel>
      </Tabs>
      {tab === 'custom' ? (
        <div className="flex items-center gap-2">
          <Input
            size="sm"
            type="date"
            aria-label={t('from')}
            value={from}
            min={to ? shift(to, -365) : undefined}
            max={to || undefined}
            onChange={(e) => edit({ from: e.target.value, range: 'custom' })}
          />
          <span aria-hidden="true" className="text-role-ink-muted">
            –
          </span>
          <Input
            size="sm"
            type="date"
            aria-label={t('to')}
            value={to}
            min={from || undefined}
            max={from ? shift(from, 365) : undefined}
            onChange={(e) => edit({ to: e.target.value, range: 'custom' })}
          />
        </div>
      ) : null}
      <Select
        size="sm"
        fit
        aria-label={t('source')}
        value={get('source')}
        onValueChange={(source) => edit({ source })}
        options={[
          { value: '', label: t('allSources') },
          ...sourceEnum.options.map((s) => ({ value: s, label: tSource(s) })),
        ]}
      />
      <Select
        size="sm"
        fit
        aria-label={t('status')}
        value={get('status')}
        onValueChange={(status) => edit({ status })}
        options={[
          { value: '', label: t('allStatuses') },
          ...leadStatus.options.map((s) => ({ value: s, label: tStatus(s) })),
        ]}
      />
      <Select
        size="sm"
        fit
        aria-label={t('campaign')}
        value={known}
        onValueChange={(campaign) => edit({ campaign })}
        options={[
          { value: '', label: t('allCampaigns') },
          { value: NO_CAMPAIGN, label: t('noCampaign') },
          ...campaigns.map((c) => ({ value: c, label: c })),
          // A shared link can name a campaign that is not in this window: keep it visible.
          ...(known && known !== NO_CAMPAIGN && !campaigns.includes(known)
            ? [{ value: known, label: known }]
            : []),
        ]}
      />
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => edit({ source: '', status: '', campaign: '', from: '', to: '' })}
        >
          {t('clear')}
        </Button>
      ) : null}
    </search>
  );
}
