'use client';

import { useTranslations } from 'next-intl';
import { memo } from 'react';
import type { InboxChat } from '../../contracts/inbox.ts';
import { cx } from '../../lib/cx.ts';
import { personColor } from '../../lib/design/avatar.ts';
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
  via,
  onOpen,
  onToggleStar,
}: {
  chat: InboxChat;
  current: boolean;
  /** The name of the number this chat is on; shown while the list mixes numbers. */
  via?: string | undefined;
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
          'flex w-full cursor-pointer items-center gap-3 rounded-field px-3 py-2.5 text-start transition-colors duration-150',
          current ? 'bg-role-raised' : 'hover:bg-role-hover',
        )}
      >
        <Avatar name={name} size="lg" color={personColor(chat.contactId)} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate font-heading text-body text-role-ink">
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
          {/* The last line keeps its end free for the star, which is a button of its own on top of the row. */}
          <div className={cx('flex min-h-5 items-center gap-2', !via && 'pe-8')}>
            <p
              className={cx(
                'min-w-0 flex-1 truncate text-label',
                unread ? 'font-heading text-role-ink' : 'font-body text-role-ink-muted',
              )}
            >
              <UserText>{preview}</UserText>
            </p>
            {unread ? (
              <span
                role="status"
                aria-label={t('list.unreadCount', { n: chat.unreadCount })}
                className="grid h-5 min-w-5 flex-none place-items-center rounded-[10px] bg-role-accent px-1.5 font-heading text-[12px] text-role-on-fill tabular-nums"
              >
                {pill}
              </span>
            ) : null}
          </div>
          {via ? (
            <p className="truncate pe-8 text-[12px] text-role-ink-muted">
              <bdi>{via}</bdi>
            </p>
          ) : null}
        </div>
      </button>
      <button
        type="button"
        aria-pressed={chat.starred}
        aria-label={chat.starred ? t('list.unstar') : t('list.star')}
        title={chat.starred ? t('list.unstar') : t('list.star')}
        onClick={() => onToggleStar(chat.conversationId, !chat.starred)}
        className={cx(
          'focus-ring absolute end-2 bottom-1.5 grid size-7 cursor-pointer place-items-center rounded-field transition-[opacity,color] duration-150 hover:text-role-accent',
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
