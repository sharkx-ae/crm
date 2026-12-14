import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { logoRules } from '../../theme/tokens.generated.ts';
import { colors } from '../../theme/theme.ts';
import { lockup, monogram } from './logo.generated.ts';

// Logos only through these two, drawn from the real brand files (never redrawn). Pure White on the dark theme.
// Minimum sizes come from the brand tokens: lockup 96, monogram 24. Never both on one screen.
type Part = { viewBox: string; paths: readonly string[] };

function Mark({
  part,
  width,
  height,
  label,
}: {
  part: Part;
  width: number;
  height: number;
  label: string;
}) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height }}>
      <Svg width={width} height={height} viewBox={part.viewBox}>
        {part.paths.map((d) => (
          <Path key={d} d={d} fill={colors.ink} fillRule="evenodd" />
        ))}
      </Svg>
    </View>
  );
}

/** The wordmark lockup (sign-in and splash). `width` is clamped to the 96 minimum. */
export function YanLogo({ width = 220, label }: { width?: number; label: string }) {
  const w = Math.max(width, logoRules.minLockupPx);
  return <Mark part={lockup} width={w} height={w / logoRules.lockupRatio} label={label} />;
}

/** The Y monogram (header of every tab). `size` is clamped to the 24 minimum. */
export function YanMonogram({ size = 28, label }: { size?: number; label: string }) {
  const s = Math.max(size, logoRules.minMonogramPx);
  return <Mark part={monogram} width={s} height={s * (438.8 / 405.4)} label={label} />;
}
