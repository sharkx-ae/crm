'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { leadStatus, source as sourceEnum } from '../../contracts/common.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';

const KEYS = ['from', 'to', 'source', 'status'] as const;

/**
 * Date range, source and (optionally) qualification, for the Pipeline and Reports. The address holds every choice
 * (?from&to&source&status), so the server renders the result and a reload or a shared link keeps the view.
 * Dates are the client's own calendar days. Setting a date drops the Reports 7/30/90 tab (`range`).
 */
export function LeadFilters({ withStatus }: { withStatus: boolean }) {
  const t = useTranslations('common.filters');
  const tSource = useTranslations('common.source');
  const tStatus = useTranslations('common.status');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const get = (key: (typeof KEYS)[number]) => params.get(key) ?? '';
  const from = get('from');
  const to = get('to');
  const active = KEYS.some((k) => get(k) !== '');

  const set = (change: Partial<Record<(typeof KEYS)[number], string>>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if ('from' in change || 'to' in change) next.delete('range');
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  return (
    <search aria-label={t('label')} className="flex flex-wrap items-end gap-2 rail:gap-3">
      <div className="flex flex-col gap-1 text-label text-role-ink-muted">
        <span aria-hidden="true">{t('from')}</span>
        <Input
          size="sm"
          type="date"
          aria-label={t('from')}
          value={from}
          max={to || undefined}
          onChange={(e) => set({ from: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1 text-label text-role-ink-muted">
        <span aria-hidden="true">{t('to')}</span>
        <Input
          size="sm"
          type="date"
          aria-label={t('to')}
          value={to}
          min={from || undefined}
          onChange={(e) => set({ to: e.target.value })}
        />
      </div>
      <Select
        size="sm"
        fit
        aria-label={t('source')}
        value={get('source')}
        onValueChange={(source) => set({ source })}
        options={[
          { value: '', label: t('allSources') },
          ...sourceEnum.options.map((s) => ({ value: s, label: tSource(s) })),
        ]}
      />
      {withStatus ? (
        <Select
          size="sm"
          fit
          aria-label={t('status')}
          value={get('status')}
          onValueChange={(status) => set({ status })}
          options={[
            { value: '', label: t('allStatuses') },
            ...leadStatus.options.map((s) => ({ value: s, label: tStatus(s) })),
          ]}
        />
      ) : null}
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => set({ from: '', to: '', source: '', status: '' })}
        >
          {t('clear')}
        </Button>
      ) : null}
    </search>
  );
}
