import { describe, expect, it } from 'vitest';
import * as f from '../../../tests/helpers/files.ts';
import {
  cleanFileName,
  fitsMessageType,
  headerFileName,
  isInline,
  sendTypeOf,
  sniffFile,
} from './file-type.ts';

// R15 D5: the type of a file comes from its bytes. Names and claimed types never enter this file.

describe('sniffFile', () => {
  it.each([
    ['jpeg', f.JPEG, 'image/jpeg', 'image'],
    ['png', f.PNG, 'image/png', 'image'],
    ['webp', f.WEBP, 'image/webp', 'image'],
    ['mp4', f.MP4, 'video/mp4', 'video'],
    ['3gpp', f.GPP, 'video/3gpp', 'video'],
    ['m4a', f.M4A, 'audio/mp4', 'audio'],
    ['ogg opus voice note', f.OGG_OPUS, 'audio/ogg', 'audio'],
    ['mp3', f.MP3, 'audio/mpeg', 'audio'],
    ['amr', f.AMR, 'audio/amr', 'audio'],
    ['pdf', f.PDF, 'application/pdf', 'document'],
    ['plain text', f.TXT, 'text/plain', 'document'],
    ['old word', f.DOC, 'application/msword', 'document'],
    ['old excel', f.XLS, 'application/vnd.ms-excel', 'document'],
    ['old powerpoint', f.PPT, 'application/vnd.ms-powerpoint', 'document'],
    [
      'docx',
      f.DOCX,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'document',
    ],
    [
      'xlsx (content types last)',
      f.XLSX,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'document',
    ],
    [
      'pptx',
      f.PPTX,
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'document',
    ],
  ] as const)('%s', (_n, bytes, mime, kind) => {
    expect(sniffFile(bytes)).toEqual({ mime, kind });
  });

  it('never answers for svg, html, scripts, executables, archives or empty input', () => {
    expect(sniffFile(f.SVG)).toBeNull();
    expect(sniffFile(f.HTML)).toBeNull();
    expect(sniffFile(Buffer.from('#!/bin/sh\nrm -rf /\n'))).toBeNull();
    expect(sniffFile(Buffer.from('  <script>alert(1)</script>'))).toBeNull();
    expect(sniffFile(Buffer.from('<?xml version="1.0"?><svg/>'))).toBeNull();
    expect(sniffFile(f.EXE)).toBeNull();
    expect(sniffFile(f.PLAIN_ZIP)).toBeNull();
    expect(sniffFile(f.HEIC)).toBeNull();
    expect(sniffFile(Buffer.alloc(0))).toBeNull();
    expect(sniffFile(Buffer.from([0, 1, 2, 3, 4, 5]))).toBeNull();
  });

  it('a zip is Office only when its central directory names the Office part', () => {
    expect(sniffFile(f.FAKE_OFFICE)).toBeNull();
    expect(sniffFile(f.zipOf(['word/document.xml']))).toBeNull(); // no [Content_Types].xml
    // A truncated or lying end record is not trusted.
    expect(sniffFile(f.DOCX.subarray(0, f.DOCX.length - 6))).toBeNull();
  });

  it('an OLE container that is not Word, Excel or PowerPoint is refused', () => {
    expect(sniffFile(f.ole('SomethingElse'))).toBeNull();
  });

  it('text with control bytes or invalid UTF-8 is not text', () => {
    expect(sniffFile(Buffer.from([0x68, 0x69, 0x00, 0x21]))).toBeNull();
    expect(sniffFile(Buffer.from([0xc3, 0x28, 0x41, 0x42]))).toBeNull();
  });
});

describe('send rules', () => {
  it('sends photos (jpeg, png), video (mp4, 3gpp) and documents; never voice, webp or stickers', () => {
    expect(sendTypeOf('image/jpeg')).toBe('image');
    expect(sendTypeOf('video/3gpp')).toBe('video');
    expect(sendTypeOf('application/pdf')).toBe('document');
    expect(sendTypeOf('text/plain')).toBe('document');
    expect(sendTypeOf('image/webp')).toBeNull();
    expect(sendTypeOf('audio/ogg')).toBeNull();
    expect(sendTypeOf('audio/mp4')).toBeNull();
  });
});

describe('received files', () => {
  it('fit their message type: a document may hold any allowed type, the rest must match', () => {
    const jpeg = { mime: 'image/jpeg', kind: 'image' } as const;
    const pdf = { mime: 'application/pdf', kind: 'document' } as const;
    const mp4 = { mime: 'video/mp4', kind: 'video' } as const;
    expect(fitsMessageType('image', jpeg)).toBe(true);
    expect(fitsMessageType('image', pdf)).toBe(false);
    expect(fitsMessageType('video', jpeg)).toBe(false);
    expect(fitsMessageType('document', jpeg)).toBe(true);
    expect(fitsMessageType('audio', mp4)).toBe(true);
    expect(fitsMessageType('audio', pdf)).toBe(false);
  });

  it('are inline only when they are not documents', () => {
    expect(isInline('image', 'image/png')).toBe(true);
    expect(isInline('video', 'video/mp4')).toBe(true);
    expect(isInline('audio', 'audio/ogg')).toBe(true);
    expect(isInline('document', 'application/pdf')).toBe(false);
    // A photo sent "as a document" is still a download.
    expect(isInline('document', 'image/jpeg')).toBe(false);
  });
});

describe('cleanFileName', () => {
  it('drops the path, control and bidi characters and a leading dot', () => {
    expect(cleanFileName('C:\\Users\\a\\brochure.pdf')).toBe('brochure.pdf');
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('a\u0000b\u0007c\n.pdf')).toBe('abc.pdf');
    expect(cleanFileName('inv\u202Eoice.pdf')).toBe('invoice.pdf');
    expect(cleanFileName('.htaccess')).toBe('htaccess');
    expect(cleanFileName('   ')).toBeNull();
    expect(cleanFileName(undefined)).toBeNull();
  });

  it('cuts to 120 characters and keeps the extension', () => {
    const out = cleanFileName(`${'x'.repeat(300)}.pdf`);
    expect(out).toHaveLength(120);
    expect(out?.endsWith('.pdf')).toBe(true);
    expect(cleanFileName('y'.repeat(120))).toHaveLength(120);
    expect(cleanFileName('y'.repeat(121))).toHaveLength(120);
  });

  it('gives a header-safe name', () => {
    expect(headerFileName('a"b;c.pdf', 'application/pdf')).toBe('a_b_c.pdf');
    expect(headerFileName('عقد.pdf', 'application/pdf')).toBe('___.pdf');
    expect(headerFileName(null, 'application/pdf')).toBe('file.pdf');
  });
});
