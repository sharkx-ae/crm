import { expect, it } from 'vitest';
import { wheelOffset, wheelRow } from './wheel.ts';

it('opens with the chosen number in the middle, and not past either end', () => {
  expect(wheelOffset(9, 24, 48)).toBe(7 * 48);
  expect(wheelOffset(0, 24, 48)).toBe(0);
  expect(wheelOffset(23, 24, 48)).toBe(19 * 48); // the last five: 19 to 23, no empty space under them
  expect(wheelOffset(59, 60, 48)).toBe(55 * 48);
});

it('a row is a thumb target, and holds the number at 200% text', () => {
  expect(wheelRow(1)).toBe(48);
  expect(wheelRow(2)).toBe(48);
  expect(wheelRow(3)).toBe(wheelRow(2)); // the app's text stops growing at 200%
});
