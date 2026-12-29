import { removeSystemCopies } from '../files/leftovers.ts';
import { type Attachment, DOCUMENT_TYPES, fallbackName, kindOf } from './attachment.ts';

// The system pickers behind the paperclip (M5 7c). Each is loaded only when it is used, never at start-up. A picker the
// person cancels gives null. Nothing here reads the file: `readFile` does that, at the moment of sending.

/** One photo or video from the library. Photos are re-encoded at 80 % quality, which keeps most under the 5 MB limit. */
export async function pickPhotoOrVideo(): Promise<Attachment | null> {
  const Picker = await import('expo-image-picker');
  const res = await Picker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: false,
    quality: 0.8,
    // iPhone videos are HEVC in a QuickTime file by default, which WhatsApp does not take: have them exported as H.264 + AAC
    // at 720p, which is also what keeps most under the 16 MB limit.
    videoExportPreset: Picker.VideoExportPreset.H264_1280x720,
  });
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  const mime = a.mimeType ?? (a.type === 'video' ? 'video/mp4' : 'image/jpeg');
  const kind = kindOf(mime) ?? (a.type === 'video' ? 'video' : 'image');
  return {
    uri: a.uri,
    name: a.fileName ?? fallbackName(kind, mime),
    mime,
    size: a.fileSize ?? null,
    kind,
  };
}

/** One document (pdf, text, Word, Excel or PowerPoint) from the phone's files. */
export async function pickDocument(): Promise<Attachment | null> {
  const Picker = await import('expo-document-picker');
  const res = await Picker.getDocumentAsync({
    type: DOCUMENT_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  removeSystemCopies(); // the app reads the picker's copy (M23-37)
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  const mime = a.mimeType ?? 'application/octet-stream';
  return {
    uri: a.uri,
    name: a.name || fallbackName('document', mime),
    mime,
    size: a.size ?? null,
    kind: kindOf(mime) ?? 'document',
  };
}

/** The bytes of a picked file, read only when it is sent. */
export async function readFile(uri: string): Promise<Blob> {
  const res = await fetch(uri);
  return res.blob();
}
