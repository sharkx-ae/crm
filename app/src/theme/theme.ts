import { darkRoles, palette, radius as radiusTokens } from './tokens.generated.ts';

// The only place components take colour, spacing, radius and type from. Colours come from the generated roles
// (skills/yan-crm-brand-guidelines/assets/tokens.json): no hex anywhere else (scripts/check-no-hex.mjs).
export const colors = { ...darkRoles, yan: palette } as const;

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

// App scale of the guide (tokens.json type.appScale). Minimum body 16, minimum label 12 (M0d).
export const typography: Record<TextVariant, Variant> = {
  title: { fontFamily: fonts.displayStrong, fontSize: 28, lineHeight: 34, letterSpacing: -0.56 },
  section: { fontFamily: fonts.displayStrong, fontSize: 20, lineHeight: 26 },
  body: { fontFamily: fonts.text, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: fonts.textStrong, fontSize: 16, lineHeight: 24 },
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
