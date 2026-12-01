import { describe, expect, it } from 'vitest';
import { searchShape } from './search.ts';

describe('inbox search', () => {
  it('escapes like wildcards', () => {
    expect(searchShape('a\\b%c_').pattern).toBe('%a\\\\b\\%c\\_%');
  });

  it('drops a leading 0 from a phone and ignores a short digit run', () => {
    expect(searchShape('050 412').phone).toBe('50412');
    expect(searchShape('+971 50 412').phone).toBe('97150412');
    expect(searchShape('ab').phone).toBeNull();
  });

  it('message text starts at 3 characters', () => {
    expect(searchShape('ab').text).toBe(false);
    expect(searchShape('abc').text).toBe(true);
  });
});
