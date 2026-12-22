'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { useProject } from '../shell/project-context.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { MediaIcon } from './media-icons.tsx';

// R15 S1: a stored video, voice note or document in the thread. The bytes come from the BFF route (same origin, session
// cookie), never from Meta. A document is a card with a Download link: it is served as an attachment and never shown
// inline. A file over the 16 MB cap was never downloaded: the card says so and sends the person to the phone.

/** The cap of the api for a stored file (R15 D2). A failed file whose known size is above it is "too large". */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

export const isTooLarge = (m: WaChatMessage): boolean =>
  m.media === 'failed' && (m.file?.size ?? 0) > MAX_FILE_BYTES;

export function useFileSize(): (bytes: number) => string {
  const locale = useLocale();
  return (bytes) => {
    const mb = bytes / (1024 * 1024);
    const fmt = (unit: string, v: number, digits: number) =>
      new Intl.NumberFormat(locale, {
        style: 'unit',
        unit,
        unitDisplay: 'narrow',
        maximumFractionDigits: digits,
      }).format(v);
    if (mb >= 1) return fmt('megabyte', mb, 1);
    return fmt('kilobyte', Math.max(1, Math.round(bytes / 1024)), 0);
  };
}

export function MessageFile({ message }: { message: WaChatMessage }) {
  const t = useTranslations('inbox');
  const { id: projectId } = useProject();
  const size = useFileSize();
  const src = `/api/projects/${projectId}/messages/${message.id}/media`;
  const tooLarge = isTooLarge(message);
  const caption = message.text?.trim() ? message.text : null;
  const captionNode = caption ? (
    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
      <UserText>{caption}</UserText>
    </p>
  ) : null;

  if (message.type === 'video' && !tooLarge) {
    return (
      <div className="flex flex-col gap-1">
        {/* biome-ignore lint/a11y/useMediaCaption: a customer's own clip: there is no caption track to offer */}
        <video
          controls
          preload="none"
          src={src}
          aria-label={caption ?? t('type.video')}
          className="block max-h-72 w-full max-w-72 rounded-field bg-role-page"
        />
        {captionNode}
      </div>
    );
  }
  if (message.type === 'audio' && !tooLarge) {
    return (
      <div className="flex flex-col gap-1">
        {/* biome-ignore lint/a11y/useMediaCaption: a voice note has no caption track */}
        <audio
          controls
          preload="none"
          src={src}
          aria-label={t('type.audio')}
          className="w-60 max-w-full"
        />
      </div>
    );
  }

  const name = message.file?.name ?? t('file.unnamed');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <span className="flex size-10 flex-none items-center justify-center rounded-field bg-role-page text-role-ink">
          <MediaIcon type={message.type === 'text' ? 'other' : message.type} className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="font-heading text-role-ink [overflow-wrap:anywhere]">
            <bdi dir="auto">{name}</bdi>
          </p>
          <p className="text-label text-role-ink-muted">
            {message.file && message.file.size > 0
              ? size(message.file.size)
              : t(`type.${message.type}`)}
          </p>
        </div>
      </div>
      {captionNode}
      {tooLarge ? (
        <p className="text-label text-role-ink-muted">{t('file.tooLarge')}</p>
      ) : (
        <Button asChild variant="secondary" size="sm" className="self-start">
          <a href={src} download>
            {t('file.download')}
          </a>
        </Button>
      )}
    </div>
  );
}
