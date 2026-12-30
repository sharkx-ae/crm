import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { layout, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { gradients } from '../../theme/tokens.generated.ts';
import { Icon, type IconName } from './icon.tsx';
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
  accessibilityLabel = label,
  icon,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
  /** What a screen reader says when the label alone does not say which item it is for. */
  accessibilityLabel?: string;
  /** A 1.5 stroke icon before the label; the label still carries the meaning. null: no icon, also on a danger button. */
  icon?: IconName | null;
}) {
  const { name, colors } = useTheme();
  const styles = useStyles();
  const [pressed, setPressed] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const inactive = disabled || loading;
  const primary = variant === 'primary';
  const danger = variant === 'danger';
  // In Light, Ember is too weak as text on White: a dangerous button has an Ember border and icon, and an Indigo label
  // (M24 S1). So it has an icon there unless the caller passes null (sign out: the word says it).
  const shownIcon = icon === undefined && danger && name === 'light' ? 'alert' : icon;
  const iconColor = primary ? colors.onAccent : danger ? colors.dangerIcon : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((cur) =>
          cur && cur.width === width && cur.height === height ? cur : { width, height },
        );
      }}
      style={[
        styles.base,
        fullWidth ? styles.full : styles.auto,
        primary && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'danger' && styles.danger,
        { opacity: inactive ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {primary && size ? <SpectrumFill width={size.width} height={size.height} /> : null}
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={primary ? colors.onAccent : colors.ink} /> : null}
        {shownIcon && !loading ? <Icon name={shownIcon} size={20} color={iconColor} /> : null}
        <Text
          variant="bodyStrong"
          tone={primary ? 'onAccent' : 'ink'}
          numberOfLines={2}
          style={styles.label}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

// The Spectrum gradient of the guide, drawn with SVG at the size the button measured (no extra dependency). It sits
// on a solid first-stop Blue, so if the drawing ever fails the button is still a button with a Deep Void label.
// (The first phone test showed an absolute-fill SVG inside a clipping container cut the label in half on Android.)
function SpectrumFill({ width, height }: { width: number; height: number }) {
  const styles = useStyles();
  const [from, via, to] = gradients.spectrum.stops;
  return (
    <Svg width={width} height={height} style={styles.fill} pointerEvents="none">
      <Defs>
        <LinearGradient
          id="spectrum"
          x1="0"
          y1="0"
          x2={width}
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <Stop offset="0" stopColor={from} />
          <Stop offset="0.5" stopColor={via} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} rx={radius.control} fill="url(#spectrum)" />
    </Svg>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    base: {
      minHeight: MIN_TARGET,
      borderRadius: radius.control,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: space[5],
      paddingVertical: space[3],
    },
    primary: { backgroundColor: gradients.spectrum.stops[0] },
    fill: { position: 'absolute', top: 0, start: 0 },
    full: { alignSelf: 'stretch' },
    auto: { alignSelf: 'flex-start' },
    secondary: { borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.panel },
    danger: { borderWidth: 1.5, borderColor: colors.danger, backgroundColor: colors.panel },
    row: { flexDirection: 'row', alignItems: 'center', gap: layout.icon },
    label: { flexShrink: 1, textAlign: 'center' },
  }),
);
