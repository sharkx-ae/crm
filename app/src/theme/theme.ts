import {
  chartTheme,
  darkRoles,
  gradients,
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
  /** The colour stops of the one trend line, left to right. */
  readonly trend: readonly [string, string, ...string[]];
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
    trend: gradients.spectrum.stops,
  },
  light: {
    ...lightRoles,
    yan: palette,
    // Indigo (chart-theme.json), at 55 percent so that a bar is 3:1 on a white panel: at 20 percent it hardly showed.
    quiet: `${palette.indigo}8C`,
    dayBar: `${palette.indigo}8C`,
    skeleton: `${palette.indigo}1A`,
    neutral: palette.indigo,
    field: lightRoles.panel,
    pillEdge: lightRoles.line,
    dangerIcon: lightRoles.danger,
    switchOff: lightRoles.lineStrong,
    switchThumb: lightRoles.panel,
    chartAxis: chartTheme.axis.light,
    chartGrid: chartTheme.grid.light,
    // Spectrum as far as Violet: its Rose end is too faint on a white panel.
    trend: [gradients.spectrum.stops[0], gradients.spectrum.stops[1]],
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

/**
 * The only gaps of a screen and of a card (M24 S2). Cards and shared parts take them from here by what they separate, so
 * a screen never picks a number of its own.
 */
export const layout = {
  /** The screen edge. */
  screen: space[4],
  /** Between cards in a list. */
  list: space[3],
  /** Between sections. */
  section: space[6],
  /** Inside a normal card, on all four sides. */
  card: space[4],
  /** Inside a stat card and a small tile, on all four sides. */
  tile: space[3],
  /** The title of a card to its content. */
  title: space[3],
  /** Between groups inside a card. */
  group: space[3],
  /** A line and the line that belongs to it. */
  line: space[1],
  /** An icon and its text. */
  icon: space[2],
  /** A picture or logo and its text. */
  picture: space[3],
  /** Between two buttons. */
  button: space[2],
} as const;

/**
 * The shape of every card (M24 S2): radius 20, a hairline edge, 16 inside on all four sides, 12 between its groups.
 * A card that is a button spreads this into its own style.
 */
export const cardShell = (colors: Colors) =>
  ({
    backgroundColor: colors.panel,
    borderRadius: radius.panel,
    borderWidth: 1,
    borderColor: colors.line,
    padding: layout.card,
    gap: layout.group,
  }) as const;

/** From this system text size on, things that stand side by side go under each other, so nothing is cut off. */
export const LARGE_TEXT = 1.3;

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
  fontVariant?: ('tabular-nums' | 'lining-nums')[];
};

// App scale: the guide's (tokens.json type.appScale) made smaller on 2026-12-27 at Vansh's request so a screen shows more
// (four lead cards in one view). Body 15 (was 16), section 17 (was 20), title 24 (was 28). M24 S2: label 13, stat number 22.
export const typography: Record<TextVariant, Variant> = {
  title: { fontFamily: fonts.displayStrong, fontSize: 24, lineHeight: 30, letterSpacing: -0.48 },
  section: { fontFamily: fonts.displayStrong, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.textStrong, fontSize: 15, lineHeight: 21 },
  // Sentence case, never wide capitals on the phone (M24 S2). The web keeps its mono caps labels.
  label: { fontFamily: fonts.textMedium, fontSize: 13, lineHeight: 18 },
  numeral: {
    fontFamily: fonts.displayLight,
    fontSize: 22,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
};

/** Font scale the layout must survive without clipping (M0d: 200%). */
export const MAX_FONT_SCALE = 2;
