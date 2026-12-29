import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/error.ts';
import {
  attachmentProblem,
  attachSendProblem,
  fallbackName,
  formatSize,
  kindOf,
  MAX_FILE_BYTES,
  MAX_PHOTO_BYTES,
} from './attachment.ts';

describe('attachment (M5 7c)', () => {
  it('knows the three kinds and refuses everything else', () => {
    expect(kindOf('image/jpeg')).toBe('image');
    expect(kindOf('IMAGE/PNG')).toBe('image');
    expect(kindOf('video/mp4')).toBe('video');
    expect(kindOf('application/pdf')).toBe('document');
    expect(kindOf('image/svg+xml')).toBeNull();
    expect(kindOf('image/webp')).toBeNull(); // not a sendable photo type
    expect(kindOf('application/zip')).toBeNull();
    expect(kindOf('audio/mpeg')).toBeNull();
  });

  it('applies the limits: photo 5 MB, anything else 16 MB, empty is refused, an unknown size is left to the api', () => {
    expect(attachmentProblem({ mime: 'image/jpeg', size: MAX_PHOTO_BYTES })).toBeNull();
    expect(attachmentProblem({ mime: 'image/jpeg', size: MAX_PHOTO_BYTES + 1 })).toBe('too_large');
    expect(attachmentProblem({ mime: 'video/mp4', size: MAX_PHOTO_BYTES + 1 })).toBeNull();
    expect(attachmentProblem({ mime: 'video/mp4', size: MAX_FILE_BYTES + 1 })).toBe('too_large');
    expect(attachmentProblem({ mime: 'application/pdf', size: 0 })).toBe('empty');
    expect(attachmentProblem({ mime: 'application/pdf', size: null })).toBeNull();
    expect(attachmentProblem({ mime: 'application/x-msdownload', size: 10 })).toBe('type');
  });

  it('formats sizes and names a file the system did not name', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(340 * 1024)).toBe('340 KB');
    expect(formatSize(2.4 * 1024 * 1024)).toBe('2.4 MB');
    expect(fallbackName('image', 'image/jpeg')).toBe('photo.jpg');
    expect(fallbackName('image', 'image/png')).toBe('photo.png');
    expect(fallbackName('video', 'video/mp4')).toBe('video.mp4');
  });

  it('turns an api refusal into a code the screen translates', () => {
    const file = (reason: string) =>
      new ApiError('VALIDATION', 422, { details: { field: 'file', reason } });
    expect(attachSendProblem(file('too_large'))).toBe('too_large');
    expect(attachSendProblem(file('type_not_allowed'))).toBe('type');
    expect(attachSendProblem(file('empty'))).toBe('empty');
    expect(
      attachSendProblem(new ApiError('CONFLICT', 409, { details: { reason: 'window_closed' } })),
    ).toBe('window_closed');
    expect(attachSendProblem(new ApiError('INTERNAL', 0, { kind: 'network' }))).toBe('generic');
    expect(attachSendProblem(new Error('x'))).toBe('generic');
  });
});
