'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { LeadsPage } from '../../contracts/leads.ts';
import { type LeadFilters, pairDays } from '../../lib/leads-url.ts';
import { Button } from '../ui/button.tsx';
import { CardToolbar } from '../ui/card.tsx';
import { Input } from '../ui/input.tsx';
import { SearchField } from '../ui/search-field.tsx';
import { Select } from '../ui/select.tsx';

const SEARCH_DELAY_MS = 300;

/**
 * Search, source, (staff) owner and a date range (mockup `toolbar`). Every change goes to the address, so the server
 * renders the result: nothing here filters. The search waits 300 ms after the last key. The dates are the client's own
 * calendar days; the two ends travel together (see `pairDays`), so choosing one date filters that day.
 */
export function LeadsToolbar({
  filters,
  sources,
  owners,
  onChange,
  actions,
}: {
  filters: LeadFilters;
  sources: LeadsPage['sources'];
  /** Staff only; a client has no owner filter. */
  owners: Extract<LeadsPage, { view: 'staff' }>['owners'] | null;
  onChange: (change: Partial<LeadFilters>) => void;
  /** The screen's action (Export), at the inline end of the filter row. */
  actions?: ReactNode;
}) {
  const t = useTranslations('leads.toolbar');
  const tFilters = useTranslations('common.filters');
  const tSource = useTranslations('common.source');
  const [value, setValue] = useState(filters.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The two date ends are edited here and reach the address together, so a half-chosen range never flickers back.
  const [days, setDays] = useState({ from: filters.from, to: filters.to });

  // The address changed from elsewhere (Clear filters, back button, a link from the Overview): follow it.
  // (The search is sent trimmed: do not strip a space the person has just typed.)
  useEffect(() => setValue((v) => (v.trim() === filters.q ? v : filters.q)), [filters.q]);
  useEffect(() => setDays({ from: filters.from, to: filters.to }), [filters.from, filters.to]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const type = (next: string) => {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange({ q: next.trim() }), SEARCH_DELAY_MS);
  };

  const pickDay = (change: Partial<{ from: string; to: string }>) => {
    const next = pairDays(days, change);
    setDays(next);
    onChange(next);
  };

  return (
    <CardToolbar>
      {/*
        One Export mount only. On a phone the wrapper is a row (search + Export); from 900px `contents` lifts
        both into the toolbar flex so `order-last` + `ms-auto` park Export at the inline end after the filters.
      */}
      <div className="flex min-w-0 w-full items-center gap-2 rail:contents">
        <SearchField
          label={t('searchLabel')}
          placeholder={t('search')}
          value={value}
          onChange={type}
        />
        {actions ? (
          <div className="ms-auto flex flex-none items-center gap-2 rail:order-last">{actions}</div>
        ) : null}
      </div>
      <Select
        size="sm"
        fit
        aria-label={t('source')}
        value={filters.source}
        onValueChange={(source) => onChange({ source })}
        options={[
          { value: '', label: t('allSources') },
          ...sources.map((s) => ({ value: s, label: tSource(s) })),
          // A shared link can name a source this client has no leads from: keep it visible, never a blank box.
          ...(filters.source && !sources.some((s) => s === filters.source)
            ? [
                {
                  value: filters.source,
                  label: tSource(filters.source as LeadsPage['sources'][number]),
                },
              ]
            : []),
        ]}
      />
      {owners ? (
        <Select
          size="sm"
          fit
          aria-label={t('owner')}
          value={filters.owner}
          onValueChange={(owner) => onChange({ owner })}
          options={[
            { value: '', label: t('allOwners') },
            { value: 'unassigned', label: t('unassigned') },
            ...owners.map((o) => ({
              value: o.id,
              label: o.active ? o.name : t('inactiveOwner', { name: o.name }),
            })),
            ...(filters.owner &&
            filters.owner !== 'unassigned' &&
            !owners.some((o) => o.id === filters.owner)
              ? [{ value: filters.owner, label: t('unknownOwner') }]
              : []),
          ]}
        />
      ) : null}
      <div className="flex min-w-0 items-center gap-2 text-label text-role-ink-muted">
        <span aria-hidden="true" className="max-rail:sr-only">
          {tFilters('from')}
        </span>
        <Input
          size="sm"
          type="date"
          aria-label={tFilters('from')}
          value={days.from}
          max={days.to || undefined}
          onChange={(e) => pickDay({ from: e.target.value })}
          className="min-w-0"
        />
      </div>
      <div className="flex min-w-0 items-center gap-2 text-label text-role-ink-muted">
        <span aria-hidden="true" className="max-rail:sr-only">
          {tFilters('to')}
        </span>
        <Input
          size="sm"
          type="date"
          aria-label={tFilters('to')}
          value={days.to}
          min={days.from || undefined}
          onChange={(e) => pickDay({ to: e.target.value })}
          className="min-w-0"
        />
      </div>
      {days.from || days.to ? (
        <Button size="sm" variant="ghost" icon="x" onClick={() => pickDay({ from: '', to: '' })}>
          {t('clearDay')}
        </Button>
      ) : null}
    </CardToolbar>
  );
}
