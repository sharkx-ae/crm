import type { WaChatMessage } from '../../contracts/whatsapp.ts';

/** The api's cap for a stored file (R15 D2). A file that failed to load and is known to be bigger was never downloaded. */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

export type BubbleKind = 'text' | 'photo' | 'file' | 'tooLarge' | 'label';

type Shape = Pick<WaChatMessage, 'type' | 'media' | 'file'>;

export const isTooLarge = (m: Shape): boolean =>
  m.media === 'failed' && (m.file?.size ?? 0) > MAX_FILE_BYTES;

/**
 * What a message shows (R7, R15), the same rules as the web bubble: text as text; a stored photo as a picture; a
 * stored video, voice note or document as a file row; a file over 16 MB says so; everything else (still arriving,
 * failed, sticker, location, unsupported) keeps the typed label, never a blank or broken box.
 */
export function bubbleKind(m: Shape): BubbleKind {
  if (m.type === 'text') return 'text';
  if (m.type === 'image' && m.media === 'ready') return 'photo';
  if (m.type === 'video' || m.type === 'audio' || m.type === 'document') {
    if (m.media === 'ready') return 'file';
    if (isTooLarge(m)) return 'tooLarge';
  }
  return 'label';
}

/** 1.4 MB, 820 KB. Binary units, as the web card shows them. */
export function fileSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb * 10) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A stored picture as a data address the Image component can show without a file on disk. */
export const dataUri = (mediaType: string, base64: string) => `data:${mediaType};base64,${base64}`;
