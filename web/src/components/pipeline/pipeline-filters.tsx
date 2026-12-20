'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { leadStatus, source as sourceEnum } from '../../contracts/common.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { LeadFilters } from '../filters/lead-filters.tsx';
import { Button } from '../ui/button.tsx';
import { Drawer } from '../ui/drawer.tsx';
import { Input } from '../ui/input.tsx';
import { Select } from '../ui/select.tsx';

const KEYS = ['from', 'to', 'source', 'status'] as const;
type Draft = Record<(typeof KEYS)[number], string>;

/**
 * The Pipeline's filters. From 640 px up they stay inline (the shared LeadFilters). On a phone they fold under one
 * Filters button that shows how many are active; it opens a drawer with the same fields and one Apply button.
 * The address still holds every choice, so a reload or a shared link keeps the view.
 */
export function PipelineFilters() {
  const t = useTranslations('pipeline.board');
  const tf = useTranslations('common.filters');
  const tSource = useTranslations('common.source');
  const tStatus = useTranslations('common.status');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>({ from: '', to: '', source: '', status: '' });

  const current = (): Draft => ({
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    source: params.get('source') ?? '',
    status: params.get('status') ?? '',
  });
  const count = KEYS.filter((k) => (params.get(k) ?? '') !== '').length;
  const set = (key: keyof Draft, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const apply = () => {
    const next = new URLSearchParams(params.toString());
    for (const key of KEYS) {
      if (draft[key]) next.set(key, draft[key]);
      else next.delete(key);
    }
    next.delete('range');
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    setOpen(false);
  };

  return (
    <>
      <div className="hidden sm:block">
        <LeadFilters withStatus />
      </div>
      <div className="sm:hidden">
        <Button
          icon="filter"
          className="min-h-11"
          onClick={() => {
            setDraft(current());
            setOpen(true);
          }}
        >
          {count > 0 ? t('filtersActive', { n: count }) : t('filters')}
        </Button>
        <Drawer open={open} onOpenChange={setOpen} title={t('filters')}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              apply();
            }}
          >
            <div className="flex flex-col gap-1 text-label text-role-ink-muted">
              <span aria-hidden="true">{tf('from')}</span>
              <Input
                type="date"
                aria-label={tf('from')}
                value={draft.from}
                max={draft.to || undefined}
                onChange={(e) => set('from', e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1 text-label text-role-ink-muted">
              <span aria-hidden="true">{tf('to')}</span>
              <Input
                type="date"
                aria-label={tf('to')}
                value={draft.to}
                min={draft.from || undefined}
                onChange={(e) => set('to', e.target.value)}
              />
            </div>
            <Select
              aria-label={tf('source')}
              value={draft.source}
              onValueChange={(v) => set('source', v)}
              options={[
                { value: '', label: tf('allSources') },
                ...sourceEnum.options.map((s) => ({ value: s, label: tSource(s) })),
              ]}
            />
            <Select
              aria-label={tf('status')}
              value={draft.status}
              onValueChange={(v) => set('status', v)}
              options={[
                { value: '', label: tf('allStatuses') },
                ...leadStatus.options.map((s) => ({ value: s, label: tStatus(s) })),
              ]}
            />
            <Button type="submit" variant="primary" className="min-h-11">
              {t('apply')}
            </Button>
          </form>
        </Drawer>
      </div>
    </>
  );
}
