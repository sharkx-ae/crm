import type { ReactNode } from 'react';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { cx } from '../../lib/cx.ts';

type MediaKind = Exclude<WaChatMessage['type'], 'text'>;

// Local stroke icons (24 grid) for media placeholders. Do not edit John's icons.tsx.
const PATHS: Record<MediaKind, ReactNode> = {
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8.5" cy="10" r="1.5" />
      <path d="m21 15-5-5L5 19" />
    </>
  ),
  audio: (
    <>
      <path d="M12 3v10.5a3.5 3.5 0 1 1-2-3.15V3z" />
      <path d="M12 7h4a3 3 0 0 1 3 3v1" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="m16 10 5-3v10l-5-3z" />
    </>
  ),
  document: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </>
  ),
  sticker: (
    <>
      <path d="M12 3a9 9 0 1 0 9 9" />
      <path d="M21 12a9 9 0 0 0-9-9" />
      <path d="M8.5 10.5h.01M15.5 10.5h.01M8.5 15c1.2 1.3 2.7 2 3.5 2s2.3-.7 3.5-2" />
    </>
  ),
  location: (
    <>
      <path d="M12 21s7-5.3 7-11a7 7 0 1 0-14 0c0 5.7 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  other: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5M12 16h.01" />
    </>
  ),
};

export function MediaIcon({ type, className }: { type: MediaKind; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('size-4 flex-none', className)}
    >
      {PATHS[type]}
    </svg>
  );
}
