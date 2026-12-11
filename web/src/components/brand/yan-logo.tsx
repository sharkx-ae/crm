import { type LogoVariant, logoSize } from './logo-metrics.ts';

// The YAN CRM mark, from the supplied artwork (public/brand/yan-*.svg, made by scripts/make-yan-logos.mjs). Only the two
// brand tones exist: white (on Indigo or Void) and indigo (on Mist or White). The component refuses what the guide
// forbids: a lockup under 96 px becomes the monogram, the monogram never goes under 24 px, and it has no prop to recolour,
// tint, stretch or rotate the mark. The monogram is never placed beside the wordmark: use one or the other per surface.
export function YanLogo({
  tone,
  variant = 'lockup',
  width,
  clearSpace = false,
  label,
  className,
}: {
  tone: 'white' | 'indigo';
  variant?: LogoVariant;
  /** Width of the artwork in CSS pixels. */
  width: number;
  /** Reserve the 2X clear space round the mark (guide p7). */
  clearSpace?: boolean;
  /** The accessible name, from the string catalog. */
  label: string;
  className?: string;
}) {
  const size = logoSize(variant, width);
  const file = size.variant === 'lockup' ? 'yan-logo' : 'yan-monogram';
  return (
    // The outer span takes the caller's display classes (block, hidden ...); the padding sits on the inner one.
    <span className={className} data-logo={size.variant}>
      <span style={{ display: 'flex', padding: clearSpace ? size.clearSpace : 0 }}>
        {/* A fixed SVG file; next/image adds nothing for it and would refuse it without dangerouslyAllowSVG. */}
        <img
          src={`/brand/${file}-${tone}.svg`}
          alt={label}
          width={Math.round(size.width * 10) / 10}
          height={Math.round(size.height * 10) / 10}
          style={{ display: 'block' }}
        />
      </span>
    </span>
  );
}
