'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { HealthState } from '../../contracts/common.ts';
import type { InboxNumber } from '../../contracts/inbox.ts';
import { cx } from '../../lib/cx.ts';
import { Phone } from '../ui/bidi.tsx';

const DOT: Record<HealthState, string> = {
  connected: 'bg-yan-blue',
  needs_attention: 'bg-yan-rose',
  broken: 'bg-role-danger',
  not_connected: 'bg-role-ink-faint',
};

const RING =
  'focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-role-accent cursor-pointer';

/** Toggle pills for All numbers + each WhatsApp number (incl. disconnected). */
export function NumberChips({
  numbers,
  selectedId,
  onSelect,
}: {
  numbers: readonly InboxNumber[];
  selectedId: string | null;
  onSelect: (numberId: string | null) => void;
}) {
  const t = useTranslations('inbox.numbers');
  const tHealth = useTranslations('integrations.whatsapp.health');

  if (numbers.length === 0) return null;

  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="sr-only">{t('label')}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1 px-4 pt-2 rail:px-5">
        <ChipButton pressed={selectedId === null} onClick={() => onSelect(null)}>
          {t('all')}
        </ChipButton>
        {numbers.map((n) => (
          <ChipButton key={n.id} pressed={selectedId === n.id} onClick={() => onSelect(n.id)}>
            <span
              aria-hidden="true"
              className={cx('size-1.5 flex-none rounded-full', DOT[n.health])}
            />
            <span className="sr-only">{t('health', { health: tHealth(n.health) })}</span>
            {n.label?.trim() ? n.label : <Phone>{n.phoneE164}</Phone>}
            {n.unreadChats > 0 ? (
              <span className="tabular-nums text-role-ink-muted">
                {n.unreadChats > 99 ? '99+' : n.unreadChats}
              </span>
            ) : null}
          </ChipButton>
        ))}
      </div>
    </fieldset>
  );
}

function ChipButton({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        RING,
        'inline-flex items-center gap-1.5 border-transparent border-b-2 py-1 font-label text-role-ink-muted transition-colors duration-150 hover:text-role-ink',
        pressed && 'border-role-accent text-role-ink',
      )}
    >
      {children}
    </button>
  );
}
