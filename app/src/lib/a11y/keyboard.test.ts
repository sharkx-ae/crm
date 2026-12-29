import { describe, expect, it } from 'vitest';
import { keyboardPadding } from './keyboard-padding.ts';

describe('keyboardPadding', () => {
  it('is nothing while the keyboard is closed', () => {
    expect(keyboardPadding(0, 34)).toBe(0);
  });

  it('is the keyboard minus the bottom inset the screen already pads', () => {
    expect(keyboardPadding(300, 34)).toBe(266);
    expect(keyboardPadding(300, 0)).toBe(300);
  });

  it('never goes negative', () => {
    expect(keyboardPadding(20, 34)).toBe(0);
  });
});
