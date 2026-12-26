import { darkRoles, palette, radius as radiusTokens } from './tokens.generated.ts';

// The only place components take colour, spacing, radius and type from. Colours come from the generated roles
// (skills/yan-crm-brand-guidelines/assets/tokens.json): no hex anywhere else (scripts/check-no-hex.mjs).
export const colors = { ...darkRoles, yan: palette } as const;

// The lead status pill (M10 S4): the palette colours at 20 and 25 percent, written as alpha so no new colour is invented.
export const statusPill = {
  mqlFill: `${colors.yan.blue}33`,
  sqlFill: `${colors.yan.violet}40`,
} as const;

export const radius = {
  control: radiusTokens.control,
  panel: radiusTokens.panel,
  pill: 999,
} as const;

/** 4 pt scale. */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;

/** Touch targets: 44 pt iOS, 48 dp Android. One number that satisfies both. */
export const MIN_TARGET = 48;

/** Font family names registered by `useFonts` in the root layout (src/theme/fonts.ts). */
export const fonts = {
  displayLight: 'Sora_300Light',
  display: 'Sora_400Regular',
  displayStrong: 'Sora_600SemiBold',
  text: 'Manrope_400Regular',
  textMedium: 'Manrope_500Medium',
  textStrong: 'Manrope_700Bold',
  mono: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_500Medium',
} as const;

export type TextVariant = 'title' | 'section' | 'body' | 'bodyStrong' | 'label' | 'numeral';

type Variant = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
  textTransform?: 'uppercase';
  fontVariant?: ('tabular-nums' | 'lining-nums')[];
};

// App scale: the guide's (tokens.json type.appScale) made smaller on 2026-12-27 at Vansh's request so a screen shows more
// (four lead cards in one view). Body 15 (was 16), section 17 (was 20), title 24 (was 28). Minimum label stays 12.
export const typography: Record<TextVariant, Variant> = {
  title: { fontFamily: fonts.displayStrong, fontSize: 24, lineHeight: 30, letterSpacing: -0.48 },
  section: { fontFamily: fonts.displayStrong, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.textStrong, fontSize: 15, lineHeight: 21 },
  label: {
    fontFamily: fonts.monoMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 2.16,
    textTransform: 'uppercase',
  },
  numeral: {
    fontFamily: fonts.displayLight,
    fontSize: 32,
    lineHeight: 38,
    fontVariant: ['tabular-nums'],
  },
};

/** Font scale the layout must survive without clipping (M0d: 200%). */
export const MAX_FONT_SCALE = 2;
