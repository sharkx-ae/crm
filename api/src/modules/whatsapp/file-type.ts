import type { z } from 'zod';
import type { waMediaType } from '../../contracts/whatsapp.ts';

// R15 D5: what a file IS comes from its bytes, never from its name, Meta's `mime_type` or the browser's type. Pure: no
// database, no network, no logging. Svg, html, scripts, executables and archives are never an answer here (null).

export type FileMime = z.infer<typeof waMediaType>;
export type FileKind = 'image' | 'video' | 'audio' | 'document';
export type Sniffed = { mime: FileMime; kind: FileKind };

const at = (b: Buffer, offset: number, text: string): boolean =>
  b.length >= offset + text.length && b.toString('latin1', offset, offset + text.length) === text;

const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const utf16 = (s: string): Buffer => Buffer.from(s, 'utf16le');
const KIND_OF: Record<FileMime, FileKind> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/3gpp': 'video',
  'audio/ogg': 'audio',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/aac': 'audio',
  'audio/amr': 'audio',
  'application/pdf': 'document',
  'text/plain': 'document',
  'application/msword': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'application/vnd.ms-excel': 'document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'document',
  'application/vnd.ms-powerpoint': 'document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'document',
};
export const kindOf = (mime: FileMime): FileKind => KIND_OF[mime];

/** The Office format of a zip container, from the names in its central directory. Null for any other zip. */
function sniffOoxml(b: Buffer): FileMime | null {
  if (!at(b, 0, 'PK\u0003\u0004')) return null;
  // End of central directory record: the last 22 bytes plus up to 64 KiB of comment.
  const from = Math.max(0, b.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = b.length - 22; i >= from; i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const entries = b.readUInt16LE(eocd + 10);
  const size = b.readUInt32LE(eocd + 12);
  const offset = b.readUInt32LE(eocd + 16);
  if (offset === 0xffffffff || size === 0xffffffff || offset + size > eocd) return null;
  const names = new Set<string>();
  let p = offset;
  for (let n = 0; n < entries && n < 5000; n++) {
    if (p + 46 > offset + size || b.readUInt32LE(p) !== 0x02014b50) break;
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    if (p + 46 + nameLen > b.length) break;
    names.add(b.toString('latin1', p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (!names.has('[Content_Types].xml')) return null;
  const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const pptx = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (names.has('word/document.xml')) return docx;
  if (names.has('xl/workbook.xml')) return xlsx;
  if (names.has('ppt/presentation.xml')) return pptx;
  return null;
}

/** An old Office file (OLE2): told apart by the name of its main stream, stored as UTF-16 in the directory. */
function sniffOle(b: Buffer): FileMime | null {
  if (b.length < 512 || !b.subarray(0, 8).equals(OLE_MAGIC)) return null;
  if (b.includes(utf16('WordDocument'))) return 'application/msword';
  if (b.includes(utf16('PowerPoint Document'))) return 'application/vnd.ms-powerpoint';
  if (b.includes(utf16('Workbook')) || b.includes(utf16('Book'))) return 'application/vnd.ms-excel';
  return null;
}

/** Plain text: valid UTF-8, no NUL or control bytes, and nothing that is markup or a script. */
function sniffText(b: Buffer): boolean {
  if (b.length === 0) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return false;
  }
  const head = b.subarray(0, Math.min(b.length, 2048));
  for (const c of head) {
    if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x0c) return false;
    if (c === 0x7f) return false;
  }
  const text = head
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  if (text.startsWith('<') || text.startsWith('#!')) return false;
  return !/<\s*(svg|html|script|iframe|\?xml|!doctype)/.test(text);
}

const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'dash',
  'M4V ',
  'MSNV',
]);

/** What the bytes are, or null when they are none of the allowed types. */
export function sniffFile(b: Buffer): Sniffed | null {
  const made = (mime: FileMime): Sniffed => ({ mime, kind: KIND_OF[mime] });
  if (b.length === 0) return null;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return made('image/jpeg');
  if (
    b.length >= 8 &&
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return made('image/png');
  }
  if (at(b, 0, 'RIFF') && at(b, 8, 'WEBP')) return made('image/webp');
  if (at(b, 4, 'ftyp') && b.length >= 12) {
    const brand = b.toString('latin1', 8, 12);
    if (brand.startsWith('3gp') || brand.startsWith('3g2')) return made('video/3gpp');
    if (brand === 'M4A ' || brand === 'M4B ') return made('audio/mp4');
    if (MP4_BRANDS.has(brand)) return made('video/mp4');
    return null;
  }
  if (at(b, 0, 'OggS')) return made('audio/ogg');
  if (at(b, 0, '#!AMR')) return made('audio/amr');
  if (at(b, 0, 'ID3')) return made('audio/mpeg');
  if (b.length >= 4 && b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0) {
    const layer = ((b[1] ?? 0) >> 1) & 0x3;
    const version = ((b[1] ?? 0) >> 3) & 0x3;
    if (version !== 1 && layer === 0) return made('audio/aac');
    if (version !== 1 && layer !== 0) return made('audio/mpeg');
    return null;
  }
  if (at(b, 0, '%PDF-')) return made('application/pdf');
  const zipped = sniffOoxml(b);
  if (zipped) return made(zipped);
  const ole = sniffOle(b);
  if (ole) return made(ole);
  if (sniffText(b)) return made('text/plain');
  return null;
}

/** R15 D3: what staff may send: a photo (jpeg, png), a video (mp4, 3gpp) or a document. */
export const SENDABLE: ReadonlySet<FileMime> = new Set<FileMime>([
  'image/jpeg',
  'image/png',
  'video/mp4',
  'video/3gpp',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

/** Meta's message type for a sendable mime. */
export function sendTypeOf(mime: FileMime): 'image' | 'video' | 'document' | null {
  if (!SENDABLE.has(mime)) return null;
  const kind = KIND_OF[mime];
  return kind === 'image' || kind === 'video' || kind === 'document' ? kind : null;
}

/**
 * Does a received message of this type hold these bytes? A document message may carry any allowed type (a photo sent "as
 * a document"); the others must match their kind. An audio-only mp4 is a voice note too.
 */
export function fitsMessageType(messageType: string, s: Sniffed): boolean {
  if (messageType === 'document') return true;
  if (messageType === 'audio') return s.kind === 'audio' || s.mime === 'video/mp4';
  return messageType === s.kind;
}

/** Served inline (image, video, audio on a message of that type) or as a download (documents, always). */
export function isInline(messageType: string, mime: FileMime): boolean {
  return messageType !== 'document' && KIND_OF[mime] !== 'document';
}

/**
 * R15 D7: a file name as a phone or a browser gave it: no path, no control or bidi characters, at most 120 characters
 * (the extension is kept when the name is cut). Customer content: never logged, never in an audit row.
 */
export function cleanFileName(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let name = '';
  for (const ch of raw) {
    const c = ch.codePointAt(0) ?? 0;
    const bad =
      c < 0x20 ||
      (c >= 0x7f && c <= 0x9f) ||
      c === 0x2028 ||
      c === 0x2029 ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069);
    if (!bad) name += ch;
  }
  name = (name.split(/[\\/]/).pop() ?? '').replace(/^[.\s]+/, '').trim();
  if (name.length > 120) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
    name = name.slice(0, 120 - ext.length) + ext;
  }
  return name || null;
}

/** A name safe inside a `Content-Disposition` header: ASCII only, no quotes or separators. */
export function headerFileName(name: string | null, mime: FileMime): string {
  const ext: Partial<Record<FileMime, string>> = {
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'video/mp4': 'mp4',
    'video/3gpp': '3gp',
    'application/msword': 'doc',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  };
  const safe = (name ?? '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;%]/g, '_')
    .trim();
  return safe || `file.${ext[mime] ?? 'bin'}`;
}
