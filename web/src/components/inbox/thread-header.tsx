'use client';

import { useTranslations } from 'next-intl';
import type { RefObject } from 'react';
import type { InboxChat } from '../../contracts/inbox.ts';
import { StatusChip } from '../leads/leads-table.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { Phone, UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';

export function ThreadHeader({
  chat,
  showBack,
  showDetails,
  onBack,
  onDetails,
  headingRef,
}: {
  chat: InboxChat;
  showBack: boolean;
  showDetails: boolean;
  onBack: () => void;
  onDetails: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const t = useTranslations('inbox.thread');
  const name = chat.contactName?.trim() || chat.contactPhoneDisplay;

  return (
    <div className="flex flex-none items-center gap-3 border-sx-border border-b px-3 py-2.5">
      {showBack ? (
        <IconButton label={t('back')} icon="left" onClick={onBack} className="rtl:rotate-180" />
      ) : null}
      <Avatar name={name} />
      <div className="min-w-0 flex-1">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="truncate font-heading text-body text-sx-black outline-none"
        >
          {chat.contactName?.trim() ? (
            <UserText>{chat.contactName}</UserText>
          ) : (
            <Phone>{chat.contactPhoneDisplay}</Phone>
          )}
        </h2>
        <p className="truncate text-label text-sx-muted">
          <Phone>{chat.contactPhoneDisplay}</Phone>
          {chat.numberLabel ? ` · ${chat.numberLabel}` : null}
        </p>
      </div>
      {chat.lead ? <StatusChip status={chat.lead.status} /> : null}
      {showDetails ? (
        <Button size="sm" onClick={onDetails}>
          {t('details')}
        </Button>
      ) : null}
    </div>
  );
}
