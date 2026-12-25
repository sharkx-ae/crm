'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useState } from 'react';
import type { InboxChat } from '../../contracts/inbox.ts';
import { personColor } from '../../lib/design/avatar.ts';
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
  numberName,
  projectId,
  showBack,
  onBack,
  headingRef,
  onToggleStar,
  onMarkAsLead,
  onDelete,
}: {
  chat: InboxChat;
  /** The WhatsApp number this chat is on. Absent when the number is gone. */
  numberName?: string | null | undefined;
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
    <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2.5 border-role-line border-b px-3 py-3 rail:ps-5 rail:pe-4">
      {showBack ? (
        <IconButton label={t('back')} icon="left" onClick={onBack} className="rtl:rotate-180" />
      ) : null}
      {/* On a phone the width goes to the name and the full phone number. */}
      <span className="max-rail:hidden">
        <Avatar name={name} size="lg" color={personColor(chat.contactId)} />
      </span>
      <div className="min-w-0 flex-1 basis-24 rail:basis-40">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="truncate font-heading text-section text-role-ink outline-none"
        >
          {chat.contactName?.trim() ? (
            <UserText>{chat.contactName}</UserText>
          ) : (
            <Phone>{chat.contactPhoneDisplay}</Phone>
          )}
        </h2>
        <p className="truncate text-label text-role-ink-muted">
          <Phone>{chat.contactPhoneDisplay}</Phone>
        </p>
        {numberName ? (
          <p className="truncate text-label text-role-ink-muted">
            {t('to', { number: numberName })}
          </p>
        ) : null}
      </div>
      {chat.lead ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-wide:order-1">
          <MarkControl
            segmented
            projectId={projectId}
            lead={{ id: chat.lead.id, label: name, status: chat.lead.status }}
          />
          <Button asChild>
            <Link href={`/p/${projectId}/leads?lead=${chat.lead.id}`}>{tDetails('openLead')}</Link>
          </Button>
        </div>
      ) : onMarkAsLead ? (
        // A chat is not a lead until a person says so. Once marked, the qualification buttons above take its place.
        <Button
          icon="plus"
          className="max-wide:order-1"
          loading={marking}
          onClick={() => {
            setMarking(true);
            void onMarkAsLead(chat.conversationId).finally(() => setMarking(false));
          }}
        >
          {t('markAsLead')}
        </Button>
      ) : null}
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
    </div>
  );
}
