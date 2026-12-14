import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { gradients } from '../../theme/tokens.generated.ts';
import { Text } from './text.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';

// One Spectrum primary per screen, label in Deep Void (never white). Secondary is an outlined control; danger keeps
// the label in ink and signals with the border, because the brand never sets danger as text. Radius 14, min 48 high.
export function Button({
  label,
  onPress,
  variant = 'secondary',
  disabled = false,
  loading = false,
  fullWidth = true,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
}) {
  const [pressed, setPressed] = useState(false);
  const inactive = disabled || loading;
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.base,
        fullWidth ? styles.full : styles.auto,
        variant === 'secondary' && styles.secondary,
        variant === 'danger' && styles.danger,
        { opacity: inactive ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {primary ? <SpectrumFill /> : null}
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={primary ? colors.onAccent : colors.ink} /> : null}
        <Text variant="bodyStrong" tone={primary ? 'onAccent' : 'ink'} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

// The Spectrum gradient of the guide, drawn with SVG so no extra dependency is needed.
function SpectrumFill() {
  const [from, via, to] = gradients.spectrum.stops;
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="spectrum" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={from} />
          <Stop offset="0.5" stopColor={via} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#spectrum)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: MIN_TARGET,
    borderRadius: radius.control,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[5],
    paddingVertical: space[3],
  },
  full: { alignSelf: 'stretch' },
  auto: { alignSelf: 'flex-start' },
  secondary: { borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.panel },
  danger: { borderWidth: 1.5, borderColor: colors.danger, backgroundColor: colors.panel },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
