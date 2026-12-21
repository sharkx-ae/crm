import { describe, expect, it } from 'vitest';
import {
  CONTENT_MAX_WIDTH,
  cardColumns,
  chunk,
  DIALOG_MAX_WIDTH,
  FORM_MAX_WIDTH,
  isWide,
  kpiColumns,
  sizeClassOf,
} from './size-class.ts';

describe('sizeClassOf (M9 S1)', () => {
  it.each([
    [359, 'compact'],
    [375, 'compact'],
    [599, 'compact'],
    [600, 'medium'],
    [839, 'medium'],
    [840, 'expanded'],
    [1100, 'expanded'],
  ] as const)('a window %i pt wide is %s', (width, expected) => {
    expect(sizeClassOf(width)).toBe(expected);
  });

  it('treats a window too small to be real as compact', () => {
    expect(sizeClassOf(0)).toBe('compact');
    expect(sizeClassOf(-1)).toBe('compact');
  });
});

describe('layout rules per class', () => {
  it('cards: one column on a phone, two from medium', () => {
    expect(cardColumns('compact')).toBe(1);
    expect(cardColumns('medium')).toBe(2);
    expect(cardColumns('expanded')).toBe(2);
  });

  it('tiles: two on compact, three on medium and up, so six tiles are always whole rows', () => {
    expect(kpiColumns('compact')).toBe(2);
    expect(kpiColumns('medium')).toBe(3);
    expect(kpiColumns('expanded')).toBe(3);
    for (const sc of ['compact', 'medium', 'expanded'] as const) expect(6 % kpiColumns(sc)).toBe(0);
  });

  it('isWide is everything above compact', () => {
    expect(isWide('compact')).toBe(false);
    expect(isWide('medium')).toBe(true);
    expect(isWide('expanded')).toBe(true);
  });

  it('keeps the widths of the spec (640 content, 420 form, 480 dialog)', () => {
    expect(CONTENT_MAX_WIDTH).toBe(640);
    expect(FORM_MAX_WIDTH).toBe(420);
    expect(DIALOG_MAX_WIDTH).toBe(480);
  });

  it('a chat bubble at 82% of the content column stays under the 560 pt limit', () => {
    expect(CONTENT_MAX_WIDTH * 0.82).toBeLessThanOrEqual(560);
  });
});

describe('chunk', () => {
  it('splits into rows, the last one short', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
  it('one column is one item per row', () => {
    expect(chunk(['a', 'b'], 1)).toEqual([['a'], ['b']]);
  });
  it('an empty list has no rows', () => {
    expect(chunk([], 2)).toEqual([]);
  });
  it('never loops on a bad size', () => {
    expect(chunk([1, 2], 0)).toEqual([[1], [2]]);
    expect(chunk([1, 2], Number.NaN)).toEqual([[1], [2]]);
  });
  it('a list that grows keeps the earlier rows the same (pagination does not reshuffle)', () => {
    const before = chunk([1, 2, 3, 4], 2);
    const after = chunk([1, 2, 3, 4, 5, 6], 2);
    expect(after.slice(0, before.length)).toEqual(before);
  });
});
