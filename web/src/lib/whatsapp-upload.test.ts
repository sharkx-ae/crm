import { describe, expect, it } from 'vitest';
import { checkFile } from './whatsapp-upload.ts';

const MB = 1024 * 1024;

describe('checkFile', () => {
  it('allows photos to 5 MB and everything else to 16 MB, and one byte more is too large', () => {
    expect(checkFile({ name: 'a.JPG', size: 5 * MB })).toBeNull();
    expect(checkFile({ name: 'a.png', size: 5 * MB + 1 })).toBe('too_large');
    for (const ext of ['mp4', '3gp', 'pdf', 'txt', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']) {
      expect(checkFile({ name: `a.${ext}`, size: 16 * MB })).toBeNull();
      expect(checkFile({ name: `a.${ext}`, size: 16 * MB + 1 })).toBe('too_large');
    }
  });
  it('refuses other types and empty files', () => {
    for (const name of ['a.svg', 'a.html', 'a.exe', 'a.zip', 'a.webp', 'a.mp3', 'noext']) {
      expect(checkFile({ name, size: 10 }), name).toBe('type_not_allowed');
    }
    expect(checkFile({ name: 'a.pdf', size: 0 })).toBe('empty');
  });
});
