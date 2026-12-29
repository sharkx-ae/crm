// M9 S1: one set of layout rules, read from the WINDOW width (never the device model), so rotation, split-screen and a
// fold opening all take the same path. Pure on purpose: it is unit tested; the hook that feeds it is use-size-class.ts.

export type SizeClass = 'compact' | 'medium' | 'expanded';

/** Window width, in points, where each class starts (M9 S1). */
export const MEDIUM_FROM = 600;
export const EXPANDED_FROM = 840;

/** Content never stretches past this on a wide screen (option A): it is centred instead. */
export const CONTENT_MAX_WIDTH = 640;
/** Sign-in and the emailed code: a form column. */
export const FORM_MAX_WIDTH = 420;
/** A sheet that became a centred dialog. */
export const DIALOG_MAX_WIDTH = 480;

export function sizeClassOf(width: number): SizeClass {
  if (width >= EXPANDED_FROM) return 'expanded';
  if (width >= MEDIUM_FROM) return 'medium';
  return 'compact';
}

export const isWide = (sizeClass: SizeClass): boolean => sizeClass !== 'compact';

/** Lead cards and other card lists: one column on a phone, two from 600 pt. */
export const cardColumns = (sizeClass: SizeClass): 1 | 2 => (isWide(sizeClass) ? 2 : 1);

/** Overview tiles (at most six): two per row on a phone, three from 600 pt. */
export const kpiColumns = (sizeClass: SizeClass): 2 | 3 => (isWide(sizeClass) ? 3 : 2);

/** Rows of `size` items for a virtualised list that shows a grid without changing `numColumns` on the fly. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const n = Number.isFinite(size) && size >= 1 ? Math.floor(size) : 1;
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += n) rows.push(items.slice(i, i + n));
  return rows;
}
