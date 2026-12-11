import { useId } from 'react';
import { CENTER, HOLE, OFFSET, orbit, RX, RY, VIEW } from './orbit-geometry.ts';

// The Convergence "Orbit" (guide p16): hairline strokes, one Spectrum gradient running left to right across the whole
// drawing (a mask carries the strokes, so the gradient is not turned with each ellipse), an empty centre, no animation.
// Decorative: hidden from assistive technology. Sign-in cover and empty states only, never behind a data table (guide
// and R3 §7.4). Placeholder artwork until the brand team supplies the official file.
export function ConvergenceOrbit({
  repeats,
  stroke,
  className,
}: {
  repeats?: number;
  stroke?: number;
  className?: string;
}) {
  const id = useId().replace(/:/g, '');
  const o = orbit(repeats, stroke);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      className={className}
      data-orbit-repeats={o.repeats}
      data-orbit-hole={HOLE}
    >
      <defs>
        <linearGradient
          id={`${id}-g`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2={VIEW}
          y2="0"
        >
          <stop offset="0" stopColor="var(--color-yan-blue)" />
          <stop offset="0.5" stopColor="var(--color-yan-violet)" />
          <stop offset="1" stopColor="var(--color-yan-rose)" />
        </linearGradient>
        <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="0" width={VIEW} height={VIEW}>
          <g fill="none" stroke="#fff" strokeWidth={o.stroke}>
            {o.rotations.map((deg) => (
              <ellipse
                key={deg}
                cx={CENTER + OFFSET}
                cy={CENTER}
                rx={RX}
                ry={RY}
                transform={`rotate(${deg} ${CENTER} ${CENTER})`}
              />
            ))}
          </g>
        </mask>
      </defs>
      <rect width={VIEW} height={VIEW} fill={`url(#${id}-g)`} mask={`url(#${id}-m)`} />
    </svg>
  );
}
