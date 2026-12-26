import { WA_MAX_CAPTION, WA_MAX_FILE_BYTES } from '../../contracts/whatsapp.ts';
import { ApiError } from '../api/error.ts';

export { WA_MAX_CAPTION };

// M5 7c (R15): one photo, video or document per reply. The api decides the real type from the bytes and checks the size
// again; these checks only save a wasted upload and say why in plain words. The limits are Meta's, as the web uses them.
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_FILE_BYTES = WA_MAX_FILE_BYTES;

export type AttachmentKind = 'image' | 'video' | 'document';

const IMAGES = ['image/jpeg', 'image/png'];
const VIDEOS = ['video/mp4', 'video/3gpp'];
export const DOCUMENT_TYPES = [
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

/** What the person picked. `size` is null when the system did not say. */
export type Attachment = {
  uri: string;
  name: string;
  mime: string;
  size: number | null;
  kind: AttachmentKind;
};

export function kindOf(mime: string): AttachmentKind | null {
  const m = mime.toLowerCase();
  if (IMAGES.includes(m)) return 'image';
  if (VIDEOS.includes(m)) return 'video';
  if (DOCUMENT_TYPES.includes(m)) return 'document';
  return null;
}

export type AttachmentProblem = 'type' | 'too_large' | 'empty';

/** Why this file cannot be sent, or null. A size the system did not give is left to the api. */
export function attachmentProblem(
  file: Pick<Attachment, 'mime' | 'size'>,
): AttachmentProblem | null {
  const kind = kindOf(file.mime);
  if (!kind) return 'type';
  if (file.size === 0) return 'empty';
  if (file.size !== null) {
    if (file.size > MAX_FILE_BYTES) return 'too_large';
    if (kind === 'image' && file.size > MAX_PHOTO_BYTES) return 'too_large';
  }
  return null;
}

/** "340 KB", "2.4 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A name for a file the system gave none for (a camera photo). */
export function fallbackName(kind: AttachmentKind, mime: string): string {
  if (kind === 'image') return mime === 'image/png' ? 'photo.png' : 'photo.jpg';
  if (kind === 'video') return 'video.mp4';
  return 'file';
}

export type AttachSendProblem =
  | 'too_large'
  | 'type'
  | 'empty'
  | 'window_closed'
  | 'number_not_connected'
  | 'generic';

/** What went wrong with an upload, as a code the screen translates (422 carries the file reason, 409 the window). */
export function attachSendProblem(error: unknown): AttachSendProblem {
  if (error instanceof ApiError) {
    const reason = error.details?.reason;
    if (
      error.code === 'CONFLICT' &&
      (reason === 'window_closed' || reason === 'number_not_connected')
    ) {
      return reason;
    }
    if (error.details?.field === 'file') {
      if (reason === 'too_large' || reason === 'empty') return reason;
      if (reason === 'type_not_allowed') return 'type';
    }
  }
  return 'generic';
}
