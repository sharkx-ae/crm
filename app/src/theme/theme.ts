import {
  chartTheme,
  darkRoles,
  lightRoles,
  palette,
  radius as radiusTokens,
} from './tokens.generated.ts';

// The only place components take colour, spacing, radius and type from. Colours come from the generated roles
// (skills/yan-crm-brand-guidelines/assets/tokens.json): no hex anywhere else (scripts/check-no-hex.mjs).
// There are two themes (M24 S1), so a component never imports colours: it asks theme-context.tsx for the current ones.

export type ThemeName = 'light' | 'dark';
/** The app starts in Light (Vansh, M24 D2). The web still starts in Dark. */
export const DEFAULT_THEME: ThemeName = 'light';

export type Colors = Readonly<Record<keyof typeof darkRoles, string>> & {
  readonly yan: typeof palette;
  /** The bars of a ranked or column chart that are not the top one (chart-theme.json). */
  readonly quiet: string;
  /** The days of the Overview chart that are not the best one. */
  readonly dayBar: string;
  /** A grey block while something loads. */
  readonly skeleton: string;
  /** The quiet mark: the dot of a new lead, the ring of an open ticket. */
  readonly neutral: string;
  /** The inside of a text field. */
  readonly field: string;
  /** The edge of a pill that is filled like the page. */
  readonly pillEdge: string;
  /** The icon of a dangerous button: in Light it is Ember, the label stays Indigo. */
  readonly dangerIcon: string;
  /** A switch: the track while off, and the thumb, which must show on the highlight track in both themes. */
  readonly switchOff: string;
  readonly switchThumb: string;
  readonly chartAxis: string;
  readonly chartGrid: string;
};

export const themes: Readonly<Record<ThemeName, Colors>> = {
  dark: {
    ...darkRoles,
    yan: palette,
    quiet: `${palette.mist}52`,
    dayBar: darkRoles.accentMid,
    skeleton: darkRoles.raised,
    neutral: palette.mist,
    field: darkRoles.page,
    pillEdge: 'transparent',
    dangerIcon: darkRoles.ink,
    switchOff: darkRoles.raised,
    switchThumb: darkRoles.ink,
    chartAxis: chartTheme.axis.dark,
    chartGrid: chartTheme.grid.dark,
  },
  light: {
    ...lightRoles,
    yan: palette,
    // Indigo at low opacity (chart-theme.json).
    quiet: `${palette.indigo}33`,
    dayBar: `${palette.indigo}33`,
    skeleton: `${palette.indigo}1A`,
    neutral: palette.indigo,
    field: lightRoles.panel,
    pillEdge: lightRoles.line,
    dangerIcon: lightRoles.danger,
    switchOff: lightRoles.lineStrong,
    switchThumb: lightRoles.panel,
    chartAxis: chartTheme.axis.light,
    chartGrid: chartTheme.grid.light,
  },
};

// The lead status pill (M10 S4): the palette colours at 20 and 25 percent, written as alpha so no new colour is invented.
export const statusPill = {
  mqlFill: `${palette.blue}33`,
  sqlFill: `${palette.violet}40`,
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
