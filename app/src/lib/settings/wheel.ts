import { MAX_FONT_SCALE, MIN_TARGET, typography } from '../../theme/theme.ts';

/** How many numbers a wheel of the time sheet shows at once. */
export const WHEEL_ROWS = 5;

/** One height for every row, also at 200% text, so that the place of a number is known before it is drawn. */
export const wheelRow = (fontScale: number): number =>
  Math.max(
    MIN_TARGET,
    Math.ceil(typography.section.lineHeight * Math.min(fontScale, MAX_FONT_SCALE)) + 4,
  );

/** Where the wheel opens: the chosen number in the middle, never past the first or the last one. */
export const wheelOffset = (value: number, count: number, row: number): number =>
  Math.min(Math.max(0, value - Math.floor(WHEEL_ROWS / 2)), Math.max(0, count - WHEEL_ROWS)) * row;
