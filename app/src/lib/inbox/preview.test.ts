import { describe, expect, it } from 'vitest';
import { isLastOutbound, previewText } from './preview.ts';

const base = {
  lastPreview: 'See you at 5',
  lastType: 'text' as const,
  lastMessageAt: '2026-12-26T10:00:00.000Z',
  lastOutboundAt: null as string | null,
};
const type = (k: string) => `<${k}>`;
const you = (p: string) => `You: ${p}`;

describe('the "You: " rule (M10 S3)', () => {
  it('prefixes the preview only when the last message was ours', () => {
    expect(previewText({ ...base, lastOutboundAt: base.lastMessageAt }, type, you)).toBe(
      'You: See you at 5',
    );
    expect(previewText({ ...base, lastOutboundAt: '2026-12-26T09:00:00.000Z' }, type, you)).toBe(
      'See you at 5',
    );
    expect(previewText(base, type, you)).toBe('See you at 5');
  });

  it('names the kind of a message without text, with no "You:"', () => {
    const photo = { ...base, lastPreview: null, lastType: 'image' as const };
    expect(previewText({ ...photo, lastOutboundAt: photo.lastMessageAt }, type, you)).toBe(
      '<image>',
    );
  });

  it('is not outbound when either time is missing', () => {
    expect(isLastOutbound({ lastMessageAt: null, lastOutboundAt: null })).toBe(false);
    expect(isLastOutbound({ lastMessageAt: 'x', lastOutboundAt: null })).toBe(false);
  });
});
