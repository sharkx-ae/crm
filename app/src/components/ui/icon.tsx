import type { ReactNode } from 'react';
import { type ColorValue, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '../../theme/theme-context.tsx';

import { iconRules } from '../../theme/tokens.generated.ts';

// Stroke icons on a 24 grid, 1.5 stroke, round joins, no emoji (brand). Decorative: the label next to the icon,
// or the pressable's accessibilityLabel, carries the meaning, so the icon is hidden from screen readers.
// Where the web has an icon of the same meaning, the shape here is the web's, element for element (M24 S4): icon.test.ts
// compares them.
const ICONS = {
  overview: (
    <>
      <Rect x="3" y="3" width="7" height="9" rx="1.5" />
      <Rect x="14" y="3" width="7" height="5" rx="1.5" />
      <Rect x="14" y="12" width="7" height="9" rx="1.5" />
      <Rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  leads: (
    <>
      <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <Circle cx="9" cy="7" r="4" />
      <Path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
    </>
  ),
  // The Leads tab and the empty Leads list, as on the web. `leads` above is two people: the web's `users`.
  userplus: (
    <>
      <Circle cx="9" cy="8" r="4" />
      <Path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 4 1.5M19 8v6M16 11h6" />
    </>
  ),
  inbox: (
    <Path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5z" />
  ),
  tasks: (
    <>
      <Rect x="3" y="3" width="18" height="18" rx="3" />
      <Path d="m8 12.5 2.8 2.8L16 9.5" />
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
  filter: <Path d="M22 3H2l8 9.5V19l4 2v-8.5z" />,
  back: <Path d="m15 18-6-6 6-6" />,
  forward: <Path d="m9 18 6-6-6-6" />,
  close: <Path d="M18 6 6 18M6 6l12 12" />,
  edit: <Path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" />,
  check: <Path d="M20 6 9 17l-5-5" />,
  alert: <Path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />,
  offline: (
    <>
      <Path d="M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8a15 15 0 0 0-9.4-3.7M5 12.5a10 10 0 0 1 3.4-2M19 12.5a10 10 0 0 0-5.2-2.7M8.5 16.1a5 5 0 0 1 7 0" />
      <Path d="M12 20h.01M3 3l18 18" />
    </>
  ),
  attach: (
    <Path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
  ),
  refresh: <Path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5" />,
  lock: (
    <>
      <Rect x="4" y="11" width="16" height="10" rx="2" />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  phone: (
    <>
      <Rect x="6" y="2" width="12" height="20" rx="2.5" />
      <Path d="M11 18h2" />
    </>
  ),
  mail: (
    <>
      <Rect x="3" y="5" width="18" height="14" rx="2" />
      <Path d="m3 7 9 6 9-6" />
    </>
  ),
  down: <Path d="m6 9 6 6 6-6" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  dots: <Path d="M12 5h.01M12 12h.01M12 19h.01" />,
  up: <Path d="m18 15-6-6-6 6" />,
  trash: <Path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />,
  share: <Path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />,
  globe: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
  upload: <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />,
  clock: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3 2" />
    </>
  ),
  out: <Path d="M7 17 17 7M8 7h9v9" />,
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
      <Path d="M12 11v5M12 8h.01" />
    </>
  ),
  contact: (
    <>
      <Rect x="4" y="3" width="16" height="18" rx="2" />
      <Circle cx="12" cy="10" r="2.5" />
      <Path d="M8 17a4 4 0 0 1 8 0M2 8h2M2 12h2M2 16h2" />
    </>
  ),
  board: (
    <>
      <Circle cx="6" cy="12" r="3.2" />
      <Circle cx="18" cy="5" r="2.6" />
      <Circle cx="18" cy="19" r="2.6" />
      <Path d="m8.8 10.4 6.6-3.8M8.8 13.6l6.6 3.8" />
    </>
  ),
  chart: (
    <>
      <Path d="M3 3v18h18" />
      <Path d="M8 16v-4M13 16V8M18 16v-7" />
    </>
  ),
  plug: <Path d="M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8z" />,
  zap: <Path d="M13 2 3 14h9l-1 8 10-12h-9z" />,
  shield: (
    <>
      <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <Path d="m9 12 2 2 4-4" />
    </>
  ),
  gear: (
    <>
      <Circle cx="12" cy="12" r="3" />
      <Path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  briefcase: (
    <>
      <Rect x="2" y="7" width="20" height="14" rx="2" />
      <Path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20M10 13v1.5h4V13" />
    </>
  ),
  link: <Path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />,
  help: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Circle cx="12" cy="12" r="4" />
      <Path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" />
    </>
  ),
  list: <Path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  move: <Path d="M4 12h15M14 7l5 5-5 5M4 6v12" />,
  // A change of health, in the audit log.
  pulse: <Path d="M3 12h4l3-8 4 16 3-8h4" />,
  building: <Path d="M5 21V5l8-2v18M13 9h6v12M3 21h18M8 8h2M8 12h2M8 16h2" />,
  bell: <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" />,
  // Top right on every tab: opens the Menu (M24 S4).
  menu: <Path d="M4 6h16M4 12h16M4 18h16" />,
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
