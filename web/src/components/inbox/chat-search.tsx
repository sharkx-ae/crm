'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { SearchField } from '../ui/search-field.tsx';

const DEBOUNCE_MS = 300;
/** Plan §8.6 / §11.4: UI commits at ≥ 2 chars (message-text arm still needs ≥ 3 on the api). */
export const SEARCH_MIN_CHARS = 2;

/**
 * Search field with 300 ms debounce. Values under SEARCH_MIN_CHARS clear the query and show tooShort.
 * The term never goes in the page URL — only into client state / the BFF POST body.
 */
export function ChatSearch({
  value,
  onChange,
  broad = false,
  onClearBroad,
}: {
  /** The committed search term (empty or ≥ SEARCH_MIN_CHARS). */
  value: string;
  onChange: (q: string) => void;
  /** Api returned search_too_broad. */
  broad?: boolean;
  onClearBroad?: () => void;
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
    <div className="px-4 pt-3 pb-2 rail:px-5">
      <SearchField
        label={t('label')}
        placeholder={t('placeholder')}
        value={draft}
        onChange={setDraft}
        className="max-w-none"
      />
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
