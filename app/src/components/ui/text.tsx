import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { colors, MAX_FONT_SCALE, type TextVariant, typography } from '../../theme/theme.ts';

export type Tone = 'ink' | 'muted' | 'accent' | 'link' | 'onAccent';

const toneColor: Record<Tone, string> = {
  ink: colors.ink,
  muted: colors.inkMuted,
  accent: colors.accent,
  link: colors.link,
  onAccent: colors.onAccent,
};

export type TextProps = RNTextProps & { variant?: TextVariant; tone?: Tone };

// Every string in the app goes through this: the brand fonts, 200% font scale, and the roles for colour.
// `danger` is deliberately not a text tone: the brand uses it for icons, borders and dots only.
export function Text({ variant = 'body', tone = 'ink', style, ...rest }: TextProps) {
  return (
    <RNText
      allowFontScaling
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityRole={variant === 'title' || variant === 'section' ? 'header' : undefined}
      style={[typography[variant], { color: toneColor[tone] }, style]}
      {...rest}
    />
  );
}
