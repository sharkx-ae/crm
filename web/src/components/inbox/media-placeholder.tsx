import { useTranslations } from 'next-intl';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { UserText } from '../ui/bidi.tsx';
import { MediaIcon } from './media-icons.tsx';

/** Typed media stand-in: icon + label + optional caption. No download or preview. */
export function MediaPlaceholder({ message }: { message: WaChatMessage }) {
  const t = useTranslations('inbox');
  if (message.type === 'text') return null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 font-heading text-role-ink">
        <MediaIcon type={message.type} />
        <span>{t(`type.${message.type}`)}</span>
      </div>
      {message.text ? (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
          <UserText>{message.text}</UserText>
        </p>
      ) : null}
      <p className="text-label text-role-ink-muted">
        {message.media === 'pending' ? t('media.loading') : t('media.openInApp')}
      </p>
    </div>
  );
}
