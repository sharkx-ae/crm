import { describe, expect, it } from 'vitest';
import { anchorRow, dialogMaxHeight } from './dialog.ts';

describe('dialogMaxHeight (M9)', () => {
  it('is 90% of the window when nothing else takes space', () => {
    expect(dialogMaxHeight(1000, 16, 16)).toBe(900);
  });

  it('stops at the space left above an open keyboard (phone in landscape)', () => {
    // 412 pt window, 24 + 16 above, 216 keyboard + 16 below: 140 pt free, far less than 90% of 412 (370.8)
    expect(dialogMaxHeight(412, 24 + 16, 216 + 16)).toBe(140);
  });

  it('never goes negative when the keyboard fills the window', () => {
    expect(dialogMaxHeight(300, 40, 400)).toBe(0);
  });
});

describe('anchorRow (M9)', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  it('finds the row of a lead for one and two columns', () => {
    expect(anchorRow(ids, 'e', 1)).toBe(4);
    expect(anchorRow(ids, 'e', 2)).toBe(2);
    expect(anchorRow(ids, 'b', 2)).toBe(0);
  });
  it('is null when there is no anchor or the lead is gone', () => {
    expect(anchorRow(ids, null, 2)).toBeNull();
    expect(anchorRow(ids, 'zzz', 2)).toBeNull();
  });
  it('never divides by a bad column count', () => {
    expect(anchorRow(ids, 'c', 0)).toBe(2);
    expect(anchorRow(ids, 'c', Number.NaN)).toBe(2);
  });
});
