'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useState } from 'react';
import type { InboxChat } from '../../contracts/inbox.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { MarkControl } from '../leads/mark-control.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { Phone, UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';

// The chat header: who it is, then the lead's qualification (mark it right here) and the way to open the lead. There is
// no side panel for these, so the conversation gets the whole width.
export function ThreadHeader({
  chat,
  projectId,
  showBack,
  onBack,
  headingRef,
  onToggleStar,
  onMarkAsLead,
  onDelete,
}: {
  chat: InboxChat;
  projectId: string;
  showBack: boolean;
  onBack: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onToggleStar: (conversationId: string, starred: boolean) => void;
  /** Turns the chat into a lead (staff, and the client's own users). Absent: no button. */
  onMarkAsLead?: ((conversationId: string) => Promise<void>) | undefined;
  /** Staff only: opens the delete confirmation. Absent for a client user. */
  onDelete?: ((trigger: HTMLElement) => void) | undefined;
}) {
  const t = useTranslations('inbox.thread');
  const [marking, setMarking] = useState(false);
  const tDetails = useTranslations('inbox.details');
  const name = chat.contactName?.trim() || chat.contactPhoneDisplay;

  return (
    <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-role-line border-b px-3 py-2.5">
      {showBack ? (
        <IconButton label={t('back')} icon="left" onClick={onBack} className="rtl:rotate-180" />
      ) : null}
      <Avatar name={name} />
      <div className="min-w-0 flex-1 basis-40">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="truncate font-heading text-body text-role-ink outline-none"
        >
          {chat.contactName?.trim() ? (
            <UserText>{chat.contactName}</UserText>
          ) : (
            <Phone>{chat.contactPhoneDisplay}</Phone>
          )}
        </h2>
        <p className="truncate text-label text-role-ink-muted">
          <Phone>{chat.contactPhoneDisplay}</Phone>
          {chat.numberLabel ? ` · ${chat.numberLabel}` : null}
        </p>
      </div>
      <div className="flex flex-none items-center gap-1">
        <button
          type="button"
          aria-pressed={chat.starred}
          aria-label={chat.starred ? t('unstar') : t('star')}
          title={chat.starred ? t('unstar') : t('star')}
          onClick={() => onToggleStar(chat.conversationId, !chat.starred)}
          className={`focus-ring grid size-10 cursor-pointer place-items-center rounded-field transition-colors duration-150 hover:bg-role-hover ${chat.starred ? 'text-role-accent' : 'text-role-ink'}`}
        >
          <Icon name="star" className={chat.starred ? 'fill-current' : undefined} />
        </button>
        {onDelete ? (
          <IconButton label={t('delete')} icon="trash" onClick={(e) => onDelete(e.currentTarget)} />
        ) : null}
      </div>
      {chat.lead ? (
        <div className="flex flex-none flex-wrap items-center gap-x-4 gap-y-1">
          <MarkControl
            projectId={projectId}
            lead={{ id: chat.lead.id, label: name, status: chat.lead.status }}
          />
          <Link
            href={`/p/${projectId}/leads?lead=${chat.lead.id}`}
            className="font-label text-role-accent underline-offset-2 hover:underline focus-visible:outline-3 focus-visible:outline-role-accent"
          >
            {tDetails('openLead')}
          </Link>
        </div>
      ) : onMarkAsLead ? (
        // A chat is not a lead until a person says so. Once marked, the qualification buttons above take its place.
        <Button
          size="sm"
          icon="plus"
          loading={marking}
          onClick={() => {
            setMarking(true);
            void onMarkAsLead(chat.conversationId).finally(() => setMarking(false));
          }}
        >
          {t('markAsLead')}
        </Button>
      ) : null}
    </div>
  );
}
