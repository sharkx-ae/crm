import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { type Colors, MAX_FONT_SCALE, type TextVariant, typography } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';

export type Tone = 'ink' | 'muted' | 'accent' | 'link' | 'onAccent';

const toneColor = (colors: Colors): Record<Tone, string> => ({
  ink: colors.ink,
  muted: colors.inkMuted,
  accent: colors.accent,
  link: colors.link,
  onAccent: colors.onAccent,
});

export type TextProps = RNTextProps & { variant?: TextVariant; tone?: Tone };

// Every string in the app goes through this: the brand fonts, 200% font scale, and the roles for colour.
// `danger` is deliberately not a text tone: the brand uses it for icons, borders and dots only. A small label is muted
// unless it says otherwise (M24 S2).
export function Text({
  variant = 'body',
  tone = variant === 'label' ? 'muted' : 'ink',
  style,
  ...rest
}: TextProps) {
  const { colors } = useTheme();
  return (
    <RNText
      allowFontScaling
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityRole={variant === 'title' || variant === 'section' ? 'header' : undefined}
      style={[typography[variant], { color: toneColor(colors)[tone] }, style]}
      {...rest}
    />
  );
}
