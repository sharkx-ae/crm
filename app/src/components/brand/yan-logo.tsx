import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../../theme/theme-context.tsx';
import { logoRules } from '../../theme/tokens.generated.ts';

import { lockup, monogram } from './logo.generated.ts';

// Logos only through these two, drawn from the real brand files (never redrawn). Text colour: Indigo in light, White in dark.
// Minimum sizes come from the brand tokens: lockup 96, monogram 24. Never both on one screen.
type Part = { viewBox: string; paths: readonly string[] };

function Mark({
  part,
  width,
  height,
  label,
  color,
}: {
  part: Part;
  width: number;
  height: number;
  label: string;
  /** Instead of the text colour: White on the Indigo cover of sign-in. */
  color?: string;
}) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height }}>
      <Svg width={width} height={height} viewBox={part.viewBox}>
        {part.paths.map((d) => (
          <Path key={d} d={d} fill={color ?? colors.ink} fillRule="evenodd" />
        ))}
      </Svg>
    </View>
  );
}

/** The wordmark lockup (sign-in and splash). `width` is clamped to the 96 minimum. */
export function YanLogo({
  width = 220,
  label,
  color,
}: {
  width?: number;
  label: string;
  color?: string;
}) {
  const w = Math.max(width, logoRules.minLockupPx);
  const height = w / logoRules.lockupRatio;
  return <Mark part={lockup} width={w} height={height} label={label} color={color} />;
}

/** The Y monogram (header of every tab). `size` is clamped to the 24 minimum. */
export function YanMonogram({ size = 28, label }: { size?: number; label: string }) {
  const s = Math.max(size, logoRules.minMonogramPx);
  return <Mark part={monogram} width={s} height={s * (438.8 / 405.4)} label={label} />;
}
