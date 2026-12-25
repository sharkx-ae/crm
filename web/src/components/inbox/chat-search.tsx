'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { SearchField } from '../ui/search-field.tsx';

const DEBOUNCE_MS = 300;
/** Plan §8.6 / §11.4: UI commits at ≥ 2 chars (message-text arm still needs ≥ 3 on the api). */
export const SEARCH_MIN_CHARS = 2;

/**
 * Search field with 300 ms debounce. Values under SEARCH_MIN_CHARS clear the query and show tooShort.
 * `beside` sits at the end of the same row (the number menu). The term never goes in the page URL — only into client state / the BFF POST body.
 */
export function ChatSearch({
  value,
  onChange,
  broad = false,
  onClearBroad,
  beside,
}: {
  /** The committed search term (empty or ≥ SEARCH_MIN_CHARS). */
  value: string;
  onChange: (q: string) => void;
  /** Api returned search_too_broad. */
  broad?: boolean;
  onClearBroad?: () => void;
  beside?: ReactNode;
}) {
  const t = useTranslations('inbox.search');
  const [draft, setDraft] = useState(value);
  const trimmed = draft.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < SEARCH_MIN_CHARS;

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = trimmed.length >= SEARCH_MIN_CHARS ? trimmed : '';
      if (next !== value) onChange(next);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [onChange, value, trimmed]);

  return (
    <div>
      <div className="flex items-center gap-2">
        <SearchField
          size="lg"
          label={t('label')}
          placeholder={t('placeholder')}
          value={draft}
          onChange={setDraft}
        />
        {beside}
      </div>
      {tooShort ? (
        <p className="mt-1.5 text-label text-role-ink-muted" role="status">
          {t('tooShort')}
        </p>
      ) : null}
      {broad ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2" role="status">
          <p className="text-label text-role-ink-muted">{t('broad')}</p>
          {onClearBroad ? (
            <Button size="sm" onClick={onClearBroad}>
              {t('clear')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
