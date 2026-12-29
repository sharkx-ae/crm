import { describe, expect, it } from 'vitest';
import { bubbleKind, dataUri, fileSize, isTooLarge, MAX_FILE_BYTES } from './bubble.ts';

const file = (size: number) => ({ name: 'a.pdf', size, mime: 'application/pdf' });

describe('bubbleKind', () => {
  it('shows text as text and a ready photo as a picture', () => {
    expect(bubbleKind({ type: 'text', media: null, file: null })).toBe('text');
    expect(bubbleKind({ type: 'image', media: 'ready', file: file(10) })).toBe('photo');
  });

  it('keeps the typed label for a photo that is not ready', () => {
    expect(bubbleKind({ type: 'image', media: 'pending', file: null })).toBe('label');
    expect(bubbleKind({ type: 'image', media: 'failed', file: null })).toBe('label');
    expect(bubbleKind({ type: 'image', media: null, file: null })).toBe('label');
  });

  it('shows a stored video, voice note or document as a file row', () => {
    for (const type of ['video', 'audio', 'document'] as const) {
      expect(bubbleKind({ type, media: 'ready', file: file(10) })).toBe('file');
    }
  });

  it('says "too large" only for a failed file over the cap', () => {
    expect(bubbleKind({ type: 'document', media: 'failed', file: file(MAX_FILE_BYTES + 1) })).toBe(
      'tooLarge',
    );
    expect(bubbleKind({ type: 'document', media: 'failed', file: file(MAX_FILE_BYTES) })).toBe(
      'label',
    );
    expect(bubbleKind({ type: 'video', media: 'failed', file: null })).toBe('label');
    expect(isTooLarge({ type: 'video', media: 'ready', file: file(MAX_FILE_BYTES + 1) })).toBe(
      false,
    );
  });

  it('keeps the label for kinds the app cannot show', () => {
    for (const type of ['sticker', 'location', 'other'] as const) {
      expect(bubbleKind({ type, media: null, file: null })).toBe('label');
    }
  });
});

describe('fileSize', () => {
  it('shows kilobytes under a megabyte and one decimal above', () => {
    expect(fileSize(0)).toBe('1 KB');
    expect(fileSize(820 * 1024)).toBe('820 KB');
    expect(fileSize(1.46 * 1024 * 1024)).toBe('1.5 MB');
    expect(fileSize(16 * 1024 * 1024)).toBe('16 MB');
  });
});

describe('dataUri', () => {
  it('joins the type and the base64 bytes', () => {
    expect(dataUri('image/png', 'AAA=')).toBe('data:image/png;base64,AAA=');
  });
});
