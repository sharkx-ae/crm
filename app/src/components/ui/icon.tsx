import type { ReactNode } from 'react';
import { type ColorValue, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '../../theme/theme-context.tsx';

import { iconRules } from '../../theme/tokens.generated.ts';

// Stroke icons on a 24 grid, 1.5 stroke, round joins, no emoji (brand). Decorative: the label next to the icon,
// or the pressable's accessibilityLabel, carries the meaning, so the icon is hidden from screen readers.
const ICONS = {
  overview: (
    <>
      <Rect x="3" y="3" width="7" height="7" rx="1.5" />
      <Rect x="14" y="3" width="7" height="7" rx="1.5" />
      <Rect x="3" y="14" width="7" height="7" rx="1.5" />
      <Rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  leads: (
    <>
      <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <Circle cx="9" cy="7" r="4" />
      <Path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
    </>
  ),
  inbox: (
    <Path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5z" />
  ),
  tasks: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="m8 12.3 2.8 2.8L16 9.5" />
    </>
  ),
  user: (
    <>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  search: (
    <>
      <Circle cx="11" cy="11" r="7" />
      <Path d="m21 21-4.3-4.3" />
    </>
  ),
  filter: <Path d="M3 5h18l-7 8v6l-4 2v-8z" />,
  back: <Path d="m15 18-6-6 6-6" />,
  forward: <Path d="m9 6 6 6-6 6" />,
  close: <Path d="M6 6l12 12M18 6 6 18" />,
  edit: <Path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" />,
  check: <Path d="m5 12.5 4.5 4.5L19 7.5" />,
  alert: (
    <>
      <Path d="M12 3 2 20h20z" />
      <Path d="M12 10v4.5M12 17.5v.01" />
    </>
  ),
  offline: (
    <>
      <Path d="M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8a15 15 0 0 0-9.4-3.7M5 12.5a10 10 0 0 1 3.4-2M19 12.5a10 10 0 0 0-5.2-2.7M8.5 16.1a5 5 0 0 1 7 0" />
      <Path d="M12 20h.01M3 3l18 18" />
    </>
  ),
  attach: (
    <Path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
  ),
  refresh: <Path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" />,
  lock: (
    <>
      <Rect x="4" y="11" width="16" height="10" rx="2" />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  phone: (
    <Path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
  ),
  mail: (
    <>
      <Rect x="3" y="5" width="18" height="14" rx="2" />
      <Path d="m3 7 9 6 9-6" />
    </>
  ),
  down: <Path d="m6 9 6 6 6-6" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  dots: <Path d="M12 5.5v.01M12 12v.01M12 18.5v.01" />,
  up: <Path d="m6 15 6-6 6 6" />,
  trash: <Path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  share: <Path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />,
  globe: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
  upload: <Path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />,
  clock: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3 2" />
    </>
  ),
  out: <Path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  star: <Path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  image: (
    <>
      <Rect x="3" y="3" width="18" height="18" rx="2" />
      <Circle cx="8.5" cy="8.5" r="1.5" />
      <Path d="m21 15-5-5L5 21" />
    </>
  ),
  file: (
    <>
      <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <Path d="M14 3v5h5M9 13h6M9 17h6" />
    </>
  ),
  info: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 11v5M12 8v.01" />
    </>
  ),
  // The Menu (M13 S1), as drawn in docs/mobile/mockups.html.
  contact: (
    <>
      <Rect x="4" y="3" width="16" height="18" rx="2" />
      <Circle cx="12" cy="10" r="2.5" />
      <Path d="M8 17a4 4 0 0 1 8 0" />
    </>
  ),
  board: (
    <>
      <Rect x="3" y="4" width="5" height="16" rx="1.5" />
      <Rect x="10" y="4" width="5" height="10" rx="1.5" />
      <Rect x="17" y="4" width="4" height="13" rx="1.5" />
    </>
  ),
  chart: <Path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6" />,
  plug: <Path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />,
  zap: <Path d="M13 3 5 14h6l-1 7 8-11h-6z" />,
  shield: (
    <>
      <Path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z" />
      <Path d="m9 12 2 2 4-4" />
    </>
  ),
  gear: (
    <>
      <Circle cx="12" cy="12" r="3" />
      <Path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </>
  ),
  briefcase: (
    <>
      <Rect x="3" y="7" width="18" height="13" rx="2" />
      <Path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
    </>
  ),
  pulse: <Path d="M3 12h4l3-8 4 16 3-8h4" />,
  help: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5v.01" />
    </>
  ),
  list: <Path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  move: <Path d="M4 12h15M14 7l5 5-5 5M4 6v12" />,
  building: <Path d="M5 21V5l8-2v18M13 9h6v12M3 21h18M8 8h2M8 12h2M8 16h2" />,
  bell: <Path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/** `filled` is the selected state of a tab: the same outline with a soft accent fill under it. */
export function Icon({
  name,
  size = 24,
  color,
  filled = false,
}: {
  name: IconName;
  size?: number;
  color?: ColorValue;
  filled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View aria-hidden>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${iconRules.grid} ${iconRules.grid}`}
        fill={filled ? colors.accentMid : 'none'}
        stroke={color ?? colors.ink}
        strokeWidth={iconRules.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ICONS[name]}
      </Svg>
    </View>
  );
}
