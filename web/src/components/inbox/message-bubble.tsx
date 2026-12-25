'use client';

import { useTranslations } from 'next-intl';
import { memo } from 'react';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { cx } from '../../lib/cx.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { MediaPlaceholder } from './media-placeholder.tsx';
import { isTooLarge, MessageFile } from './message-file.tsx';
import { MessagePhoto } from './message-photo.tsx';
import { MessageStatus } from './message-status.tsx';

// Failures a second try can fix (the api refuses Retry for the others).
const RETRYABLE = new Set(['rate_limit', 'unavailable', 'unknown', 'unconfirmed']);

export const MessageBubble = memo(function MessageBubble({
  message,
  onRetry,
}: {
  message: WaChatMessage;
  onRetry?: ((messageId: string) => void) | undefined;
}) {
  const t = useTranslations('inbox.thread');
  const format = useProjectFormat();
  const outgoing = message.direction === 'out';

  return (
    <div
      // Our side is Indigo in both themes, so everything inside it (ticks, files, Retry) takes the dark theme's roles.
      data-theme={outgoing ? 'yan-dark' : undefined}
      className={cx(
        'max-w-[76%] rounded-[18px] border border-role-line px-4 pt-2.5 pb-2 text-body text-role-ink leading-normal wide:max-w-[68%]',
        outgoing
          ? 'self-end rounded-ee-md bg-yan-indigo'
          : 'self-start rounded-es-md bg-role-panel',
      )}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '0 64px' }}
    >
      {message.type === 'text' ? (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          <UserText>{message.text ?? ''}</UserText>
        </p>
      ) : message.type === 'image' && message.media === 'ready' ? (
        <MessagePhoto message={message} />
      ) : (message.type === 'video' || message.type === 'audio' || message.type === 'document') &&
        (message.media === 'ready' || isTooLarge(message)) ? (
        <MessageFile message={message} />
      ) : (
        <MediaPlaceholder message={message} />
      )}
      <small className="mt-1 block text-end text-[12px] text-role-ink-muted">
        {format.time(message.ts)}
        {message.origin === 'crm'
          ? ` · ${t('sentFromCrm')}`
          : outgoing
            ? ` · ${t('sentFromApp')}`
            : null}
        {message.origin === 'crm' && message.status ? (
          <span className="ms-1.5 align-middle">
            <MessageStatus status={message.status} />
          </span>
        ) : null}
      </small>
      {message.status === 'failed' ? (
        <p
          className="mt-1 flex flex-wrap items-center gap-2 text-label text-role-ink"
          role="status"
        >
          <span>{t(`failure.${message.failure ?? 'unknown'}`)}</span>
          {onRetry && RETRYABLE.has(message.failure ?? 'unknown') ? (
            <Button variant="secondary" size="sm" onClick={() => onRetry(message.id)}>
              {t('retry')}
            </Button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
});
