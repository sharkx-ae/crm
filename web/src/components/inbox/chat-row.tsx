'use client';

import { useTranslations } from 'next-intl';
import { memo } from 'react';
import type { InboxChat } from '../../contracts/inbox.ts';
import { cx } from '../../lib/cx.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { Avatar } from '../ui/avatar.tsx';
import { Phone, UserText } from '../ui/bidi.tsx';
import { Icon } from '../ui/icons.tsx';

const RING =
  'focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-role-accent';

function isLastOutbound(chat: InboxChat): boolean {
  if (!chat.lastOutboundAt || !chat.lastMessageAt) return false;
  return chat.lastOutboundAt === chat.lastMessageAt;
}

function previewText(
  chat: InboxChat,
  tType: (key: string) => string,
  tYou: (values: { preview: string }) => string,
): string {
  if (chat.lastPreview) {
    return isLastOutbound(chat) ? tYou({ preview: chat.lastPreview }) : chat.lastPreview;
  }
  if (chat.lastType !== 'text') return tType(chat.lastType);
  return '';
}

export const ChatRow = memo(function ChatRow({
  chat,
  current,
  onOpen,
  onToggleStar,
}: {
  chat: InboxChat;
  current: boolean;
  onOpen: (conversationId: string) => void;
  onToggleStar: (conversationId: string, starred: boolean) => void;
}) {
  const t = useTranslations('inbox');
  const format = useProjectFormat();
  const name = chat.contactName?.trim() || chat.contactPhoneDisplay;
  const unread = chat.unreadCount > 0;
  const pill = chat.unreadCount > 99 ? '99+' : String(chat.unreadCount);
  const preview = previewText(
    chat,
    (key) => t(`type.${key}`),
    (values) => t('list.you', values),
  );

  return (
    <li className="group relative">
      <button
        type="button"
        aria-current={current ? 'true' : undefined}
        onClick={() => onOpen(chat.conversationId)}
        className={cx(
          RING,
          'relative flex w-full cursor-pointer items-start gap-3 border-role-line border-b py-3 ps-4 pe-12 text-start transition-colors duration-150 hover:bg-role-page',
          current &&
            'bg-role-hover before:absolute before:inset-y-0 before:start-0 before:w-[3px] before:bg-role-accent',
          unread && 'font-heading',
        )}
      >
        <Avatar name={name} tone={unread ? 'red' : 'ink'} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-role-ink">
              {chat.contactName?.trim() ? (
                <UserText>{chat.contactName}</UserText>
              ) : (
                <Phone>{chat.contactPhoneDisplay}</Phone>
              )}
            </span>
            <span className="flex-none font-body text-label text-role-ink-muted">
              {format.ago(chat.lastMessageAt)}
            </span>
          </div>
          <p className="truncate font-body text-label text-role-ink-muted">
            <UserText>{preview}</UserText>
          </p>
        </div>
        {unread ? (
          <span
            role="status"
            aria-label={t('list.unreadCount', { n: chat.unreadCount })}
            className="grid h-5 min-w-5 flex-none place-items-center rounded-[10px] bg-role-accent px-1.5 font-heading text-[12px] text-role-on-fill tabular-nums"
          >
            {pill}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        aria-pressed={chat.starred}
        aria-label={chat.starred ? t('list.unstar') : t('list.star')}
        title={chat.starred ? t('list.unstar') : t('list.star')}
        onClick={() => onToggleStar(chat.conversationId, !chat.starred)}
        className={cx(
          'focus-ring absolute end-3 bottom-3 grid size-7 cursor-pointer place-items-center rounded-field transition-[opacity,color] duration-150 hover:text-role-accent',
          chat.starred
            ? 'text-role-accent'
            : 'text-role-ink-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100',
        )}
      >
        <Icon name="star" size="sm" className={chat.starred ? 'fill-current' : undefined} />
      </button>
    </li>
  );
});
