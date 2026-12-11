// The Convergence, form A "Orbit" (guide p16), as numbers a test can hold to the rules: 36 to 96 hairline strokes of 1 to
// 1.5 px rotating evenly round one point, the centre left empty, bleeding off at least one edge. A placeholder drawn from
// those rules until the brand team supplies the official artwork (R3 F8).

export const MIN_REPEATS = 36;
export const MAX_REPEATS = 96;
export const DEFAULT_REPEATS = 72;
export const MIN_STROKE = 1;
export const MAX_STROKE = 1.5;
export const DEFAULT_STROKE = 1.2;

/** The drawing is a 1000 x 1000 square; the point everything turns about is its middle. */
export const VIEW = 1000;
export const CENTER = VIEW / 2;
/** Each ellipse: semi-axes, and how far its middle sits from the point. Nearest approach to the point is OFFSET - RX. */
export const RX = 260;
export const RY = 88;
export const OFFSET = 380;
/** The empty disc round the point: no stroke comes closer than this. */
export const HOLE = OFFSET - RX;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export type Orbit = { repeats: number; stroke: number; rotations: number[] };

export function orbit(repeats = DEFAULT_REPEATS, stroke = DEFAULT_STROKE): Orbit {
  const n = Math.round(clamp(repeats, MIN_REPEATS, MAX_REPEATS));
  return {
    repeats: n,
    stroke: clamp(stroke, MIN_STROKE, MAX_STROKE),
    // Half a turn is enough: an ellipse turned 180 degrees about the point is another ellipse, so spread them over 360.
    rotations: Array.from({ length: n }, (_, i) => (360 / n) * i),
  };
}
