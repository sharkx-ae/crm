import { beforeEach, describe, expect, it } from 'vitest';
import { mediaCache } from './media-cache.ts';

describe('mediaCache', () => {
  beforeEach(() => mediaCache.clear());

  it('keeps the twelve most recently used pictures', () => {
    for (let i = 0; i < 13; i++) mediaCache.set(`k${i}`, `v${i}`);
    expect(mediaCache.size()).toBe(12);
    expect(mediaCache.get('k0')).toBeUndefined();
    expect(mediaCache.get('k12')).toBe('v12');
  });

  it('a read keeps a picture alive', () => {
    for (let i = 0; i < 12; i++) mediaCache.set(`k${i}`, `v${i}`);
    mediaCache.get('k0');
    mediaCache.set('k12', 'v12');
    expect(mediaCache.get('k0')).toBe('v0');
    expect(mediaCache.get('k1')).toBeUndefined();
  });

  it('is emptied by clear', () => {
    mediaCache.set('a', 'b');
    mediaCache.clear();
    expect(mediaCache.size()).toBe(0);
  });
});
