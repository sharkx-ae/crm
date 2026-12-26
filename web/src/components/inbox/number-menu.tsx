'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { HealthState } from '../../contracts/common.ts';
import type { InboxNumber } from '../../contracts/inbox.ts';
import { cx } from '../../lib/cx.ts';
import { SourceMark } from '../leads/source-badge.tsx';
import { Phone } from '../ui/bidi.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuRadioGroup, MenuRadioItem } from '../ui/menu.tsx';

const DOT: Record<HealthState, string> = {
  connected: 'bg-yan-blue',
  needs_attention: 'bg-yan-rose',
  broken: 'bg-role-danger',
  not_connected: 'bg-role-ink-faint',
};
const ALL = '';

/** What a number is called everywhere in the inbox: its label, else its phone number. */
export const numberName = (n: InboxNumber): string => n.label?.trim() || n.phoneE164;

/**
 * Which WhatsApp number the chat list shows: a menu beside the search field, "All numbers" first. Each row says the
 * number's name, phone, connection in words (the dot only repeats it) and unread chats. Disconnected numbers stay listed.
 */
export function NumberMenu({
  numbers,
  selectedId,
  unreadAll,
  onSelect,
}: {
  numbers: readonly InboxNumber[];
  selectedId: string | null;
  /** Unread chats over every number. */
  unreadAll: number;
  onSelect: (numberId: string | null) => void;
}) {
  const t = useTranslations('inbox.numbers');
  const tHealth = useTranslations('integrations.whatsapp.health');

  if (numbers.length === 0) return null;

  const selected = numbers.find((n) => n.id === selectedId);
  // A number deleted meanwhile is still in the address: nothing is chosen until the person picks again.
  const current = selected ? numberName(selected) : t(selectedId ? 'choose' : 'all');

  return (
    <Menu
      label={t('label')}
      trigger={
        <button
          type="button"
          aria-label={t('current', { number: current })}
          className="focus-ring flex h-11 w-[9.5rem] flex-none cursor-pointer items-center gap-1.5 rounded-field border border-role-line-strong bg-role-panel px-2.5 text-start font-label text-body text-role-ink transition-colors duration-150 hover:border-role-ink wide:w-44"
        >
          <SourceMark source="whatsapp" size={20} />
          <bdi className="min-w-0 flex-1 truncate">{current}</bdi>
          <Icon name="down" size="sm" />
        </button>
      }
    >
      <MenuRadioGroup
        value={selectedId ?? ALL}
        onValueChange={(id) => id !== (selectedId ?? ALL) && onSelect(id === ALL ? null : id)}
      >
        <NumberRow
          value={ALL}
          dot="bg-role-ink-faint"
          name={t('all')}
          detail={t('count', { n: numbers.length })}
          unread={unreadAll}
        />
        {numbers.map((n) => (
          <NumberRow
            key={n.id}
            value={n.id}
            dot={DOT[n.health]}
            name={numberName(n)}
            detail={
              <>
                {n.label?.trim() ? (
                  <>
                    <Phone>{n.phoneE164}</Phone>
                    {' · '}
                  </>
                ) : null}
                {tHealth(n.health)}
              </>
            }
            unread={n.unreadChats}
          />
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}

function NumberRow({
  value,
  dot,
  name,
  detail,
  unread,
}: {
  value: string;
  dot: string;
  name: string;
  detail: ReactNode;
  unread: number;
}) {
  const t = useTranslations('inbox.numbers');
  return (
    <MenuRadioItem value={value} className="min-h-[54px]">
      <span aria-hidden="true" className={cx('size-2 flex-none rounded-full', dot)} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <bdi className="truncate font-heading">{name}</bdi>
        <span className="font-body text-label text-role-ink-muted">{detail}</span>
      </span>
      {unread > 0 ? (
        <span className="flex-none font-body text-label text-role-ink-muted tabular-nums">
          {t('unread', { n: unread > 99 ? '99+' : String(unread) })}
        </span>
      ) : null}
    </MenuRadioItem>
  );
}
