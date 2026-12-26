'use client';

import { useState } from 'react';
import { cx } from '../../lib/cx.ts';
import { displayColor, initials, onColor } from '../../lib/design/avatar.ts';

export type AvatarTone = 'ink' | 'red' | 'soft';

const TONE: Record<AvatarTone, string> = {
  ink: 'bg-yan-indigo text-white',
  red: 'bg-role-accent text-role-on-fill',
  soft: 'bg-role-accent-soft text-role-ink',
};
// Circle = a person (34px, 26px small, 44px large). Square = a client (28px with 8px radius, 22px small).
const SIZE = {
  circle: {
    lg: 'size-11 rounded-full text-body',
    md: 'size-[34px] rounded-full text-label',
    sm: 'size-[26px] rounded-full text-[11px]',
  },
  square: {
    lg: 'size-11 rounded-xl text-body',
    md: 'size-7 rounded-lg text-[11px]',
    sm: 'size-[22px] rounded-[7px] text-[10px]',
  },
} as const;

/**
 * Initials in a circle (a person) or a square (a client). Decorative: the name always sits next to it.
 * Pass `color` (a brand token hex) for a client square, or `personColor()` for a chat contact; the letters switch between ink and white for contrast.
 * `src` (a client square only) shows the client's site icon instead of the letters; if it fails to load the letters
 * come back. A circle ignores `src`.
 */
export function Avatar({
  name,
  shape = 'circle',
  size = 'md',
  tone = 'ink',
  color,
  src,
}: {
  name: string;
  shape?: 'circle' | 'square';
  size?: 'lg' | 'md' | 'sm';
  tone?: AvatarTone;
  color?: string;
  src?: string | undefined;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const image = shape === 'square' && src && failed !== src ? src : null;
  return (
    <span
      aria-hidden="true"
      className={cx(
        'grid flex-none place-items-center overflow-hidden font-heading',
        SIZE[shape][size],
        image ? 'bg-white p-0.5' : !color && TONE[tone],
      )}
      style={
        color && !image
          ? { backgroundColor: displayColor(color), color: onColor(displayColor(color)) }
          : undefined
      }
    >
      {image ? (
        // biome-ignore lint/performance/noImgElement: a small same-origin icon served by our own route
        <img
          src={image}
          alt=""
          className="size-full object-contain"
          onError={() => setFailed(image)}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
