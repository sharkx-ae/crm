'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { useProject } from '../shell/project-context.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Modal } from '../ui/modal.tsx';
import { MediaPlaceholder } from './media-placeholder.tsx';

// R7 S1: a stored photo in the thread. The picture comes from the BFF route (same origin, session cookie), never from
// Meta. Click opens it larger in the Modal. If the picture cannot load (deleted, expired session), the bubble falls back
// to the typed label: no broken-image box and no error to the person. Alt text is the caption, else the translated label.
export function MessagePhoto({ message }: { message: WaChatMessage }) {
  const t = useTranslations('inbox');
  const { id: projectId } = useProject();
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return <MediaPlaceholder message={message} />;

  const src = `/api/projects/${projectId}/messages/${message.id}/media`;
  const alt = message.text?.trim() || t('type.image');
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        className="focus-ring block cursor-zoom-in overflow-hidden rounded-field border-0 bg-transparent p-0"
        aria-label={t('photo.open')}
        onClick={() => setOpen(true)}
      >
        {/* biome-ignore lint/performance/noImgElement: a private, no-store route; next/image would cache and proxy it */}
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className="block max-h-72 w-full max-w-72 object-cover"
        />
      </button>
      {message.text ? (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          <UserText>{message.text}</UserText>
        </p>
      ) : null}
      {open ? (
        <Modal open onOpenChange={setOpen} title={t('photo.title')} wide>
          {/* biome-ignore lint/performance/noImgElement: same private route as above */}
          <img
            src={src}
            alt={alt}
            className="mx-auto block max-h-[70dvh] max-w-full rounded-field"
          />
          {message.text ? (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
              <UserText>{message.text}</UserText>
            </p>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}
