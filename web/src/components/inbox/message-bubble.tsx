'use client';

import { useTranslations } from 'next-intl';
import { memo } from 'react';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { cx } from '../../lib/cx.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { UserText } from '../ui/bidi.tsx';
import { MediaPlaceholder } from './media-placeholder.tsx';
import { MessagePhoto } from './message-photo.tsx';

export const MessageBubble = memo(function MessageBubble({ message }: { message: WaChatMessage }) {
  const t = useTranslations('inbox.thread');
  const format = useProjectFormat();
  const outgoing = message.direction === 'out';

  return (
    <div
      className={cx(
        'max-w-[76%] px-3.5 py-2 text-body leading-snug',
        'rounded-field',
        outgoing
          ? 'self-end rounded-ee-sm bg-role-accent-soft'
          : 'self-start rounded-es-sm border border-role-line bg-role-panel',
      )}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '0 64px' }}
    >
      {message.type === 'text' ? (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          <UserText>{message.text ?? ''}</UserText>
        </p>
      ) : message.type === 'image' && message.media === 'ready' ? (
        <MessagePhoto message={message} />
      ) : (
        <MediaPlaceholder message={message} />
      )}
      <small className="mt-1 block text-[12px] text-role-ink-muted">
        {format.time(message.ts)}
        {outgoing ? ` · ${t('sentFromApp')}` : null}
      </small>
    </div>
  );
});
