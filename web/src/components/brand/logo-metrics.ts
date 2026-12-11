// YAN CRM logo sizing rules (guide p7 and p9), pure so a test can hold them to the supplied artwork.
// Numbers are the drawn outlines of docs/brand/yan-crm/logo/YAN-CRM-logo.svg as measured by scripts/make-yan-logos.mjs
// (skills/yan-crm-brand-guidelines/assets/logos/measurements.json); logo-metrics.test.ts checks them against the files.

/** Artwork units of the full lockup (the viewBox of yan-logo-*.svg). */
export const LOCKUP = { width: 1232.7, height: 569.8 } as const;
/** Artwork units of the monogram Y (the viewBox of yan-monogram-*.svg). */
export const MONOGRAM = { width: 405.4, height: 438.8 } as const;
/** X: the cap height of the CRM descriptor, in the same units. Clear space is 2X on every side. */
export const UNIT_X = 73.7;

export const MIN_LOCKUP_PX = 96; // below this the descriptor closes up: use the monogram
export const PREFERRED_LOCKUP_PX = 260;
export const MIN_MONOGRAM_PX = 24;

export type LogoVariant = 'lockup' | 'monogram';
export type LogoSize = {
  variant: LogoVariant;
  /** Pixel size of the artwork itself (clear space not included). */
  width: number;
  height: number;
  /** Clear space on every side, 2X at this scale. */
  clearSpace: number;
};

/**
 * What to draw for a requested width. A lockup under 96 px is replaced by the monogram (the guide: "below that the
 * descriptor closes up, so switch to the monogram"), and the monogram never goes under 24 px. The monogram is never
 * returned beside a wordmark: this function answers for one mark.
 */
export function logoSize(variant: LogoVariant, requestedWidth: number): LogoSize {
  if (!Number.isFinite(requestedWidth) || requestedWidth <= 0)
    throw new Error('logo width must be positive');
  if (variant === 'lockup' && requestedWidth >= MIN_LOCKUP_PX) {
    const k = requestedWidth / LOCKUP.width;
    return {
      variant: 'lockup',
      width: requestedWidth,
      height: LOCKUP.height * k,
      clearSpace: 2 * UNIT_X * k,
    };
  }
  // A lockup too small for its descriptor becomes the monogram at the height the lockup would have had; a requested
  // monogram is taken at its width. Never under 24 px.
  const width = Math.max(
    variant === 'monogram'
      ? requestedWidth
      : ((requestedWidth * LOCKUP.height) / LOCKUP.width) * (MONOGRAM.width / MONOGRAM.height),
    MIN_MONOGRAM_PX,
  );
  const k = width / MONOGRAM.width;
  return { variant: 'monogram', width, height: MONOGRAM.height * k, clearSpace: 2 * UNIT_X * k };
}
