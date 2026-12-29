import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor } from './contrast.ts';
import {
  cardShell,
  DEFAULT_THEME,
  layout,
  MIN_TARGET,
  radius,
  statusPill,
  type ThemeName,
  themes,
  typography,
} from './theme.ts';
import {
  chartTheme,
  darkRoles,
  focusPairs,
  gradients,
  lightRoles,
  logoRules,
  nonTextPairs,
  palette,
  radius as radiusTokens,
  textPairs,
} from './tokens.generated.ts';

const source = JSON.parse(
  readFileSync(
    join(
      import.meta.dirname,
      '..',
      '..',
      '..',
      'skills',
      'yan-crm-brand-guidelines',
      'assets',
      'tokens.json',
    ),
    'utf8',
  ),
);

const chartSource = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../../skills/yan-crm-brand-guidelines/assets/chart-theme.json'),
    'utf8',
  ),
);

const hex = ([r, g, b]: readonly number[]) =>
  `#${[r, g, b].map((c) => (c as number).toString(16).padStart(2, '0')).join('')}`;
const roleNames = { dark: darkRoles, light: lightRoles } as const;
const names = ['light', 'dark'] as const satisfies readonly ThemeName[];
// A translucent colour (hover, line, a tint) is judged over the surface it sits on.
const onto = (fg: string, bg: string) => hex(over(fg, bg));
const ratio = (fg: string, bg: string) => contrast(fg, bg);

describe('generated tokens', () => {
  it('are the brand skill tokens, unchanged', () => {
    expect(palette).toEqual(source.color.palette);
    expect(darkRoles).toEqual(source.color.roles.dark);
    expect(lightRoles).toEqual(source.color.roles.light);
    expect(gradients).toEqual(source.color.gradient);
    expect(chartTheme).toEqual({ axis: chartSource.axis, grid: chartSource.grid });
    expect(radiusTokens).toEqual({ control: 14, panel: 20 });
  });

  it.each(names)('the %s theme exposes every role and the palette, nothing invented', (name) => {
    for (const [role, value] of Object.entries(roleNames[name])) {
      expect(themes[name][role as keyof typeof darkRoles]).toBe(value);
    }
    expect(themes[name].yan).toEqual(palette);
    expect(themes[name].chartAxis).toBe(chartSource.axis[name]);
    expect(themes[name].chartGrid).toBe(chartSource.grid[name]);
    expect(radius.control).toBe(14);
    expect(radius.panel).toBe(20);
  });

  it('the app starts in Light (M24 D2)', () => {
    expect(DEFAULT_THEME).toBe('light');
  });
});

describe.each(names)('contrast of the %s theme', (name) => {
  const theme = themes[name];
  const roles = roleNames[name] as Record<string, string>;
  const solid = (role: string) => onto(roles[role] as string, roles.page as string);

  it.each(textPairs[name].map((p) => [p.fg, p.bg, p.min] as const))(
    'text %s on %s is at least %s',
    (fg, bg, min) => {
      expect(ratio(solid(fg), solid(bg))).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(nonTextPairs[name].map((p) => [p.fg, p.bg, p.min] as const))(
    'non-text %s against %s is at least %s',
    (fg, bg, min) => {
      expect(ratio(solid(fg), solid(bg))).toBeGreaterThanOrEqual(min);
    },
  );

  it('the focus ring is at least 3:1 on every surface', () => {
    for (const pair of focusPairs[name]) {
      for (const bg of pair.bg) {
        expect(ratio(solid('focus'), solid(bg))).toBeGreaterThanOrEqual(pair.min);
      }
    }
  });

  it('every icon colour is at least 3:1 on the page and on a panel', () => {
    const icons = [
      theme.ink,
      theme.inkMuted,
      theme.accent,
      theme.link,
      theme.danger,
      theme.dangerIcon,
    ];
    for (const icon of icons) {
      for (const bg of [theme.page, theme.panel]) {
        expect(ratio(onto(icon, bg), bg), `${icon} on ${bg}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the trend line shows on a panel', () => {
    for (const stop of theme.trend) {
      expect(ratio(stop, theme.panel), stop).toBeGreaterThanOrEqual(3);
    }
  });

  it.runIf(name === 'light')('a quiet bar shows on a panel and differs from the top one', () => {
    for (const bar of [theme.quiet, theme.dayBar]) {
      const drawn = onto(bar, theme.panel);
      expect(ratio(drawn, theme.panel), bar).toBeGreaterThanOrEqual(3);
      expect(ratio(drawn, theme.accent), bar).toBeGreaterThanOrEqual(3);
    }
  });

  it('words are readable on a tinted status pill, on a panel and on the page', () => {
    for (const bg of [theme.panel, theme.page]) {
      for (const fill of [statusPill.mqlFill, statusPill.sqlFill, theme.raised]) {
        expect(ratio(theme.ink, onto(fill, bg))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('muted words are readable on a field, a pressed row and a selected row', () => {
    for (const bg of [theme.field, onto(theme.hover, theme.panel)]) {
      expect(ratio(theme.inkMuted, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the thumb of a switch that is off shows on its track', () => {
    expect(ratio(theme.switchThumb, onto(theme.switchOff, theme.panel))).toBeGreaterThanOrEqual(3);
  });
});

describe('the parts that are one colour in both themes', () => {
  it('our own chat bubble is Indigo and the dark words on it are readable', () => {
    for (const fg of [themes.dark.ink, themes.dark.inkMuted, themes.dark.accent]) {
      expect(ratio(fg, palette.indigo)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the primary button label is Deep Void and passes 4.5 on every Spectrum stop (white would not)', () => {
    for (const name of names) {
      expect(parseColor(themes[name].onAccent)).toEqual(parseColor(palette.void));
      for (const stop of gradients.spectrum.stops) {
        expect(ratio(themes[name].onAccent, stop)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('Light never takes Rose', () => {
    const light = JSON.stringify({ ...themes.light, yan: undefined }).toLowerCase();
    expect(light).not.toContain(palette.rose.toLowerCase());
  });
});

describe('type and touch rules of M0d', () => {
  it('body is at least 15 and labels at least 12, in the brand families', () => {
    // The guide's app scale says 16 (M0d). Vansh chose 15 on 2026-12-27 so a screen shows more (four lead cards); the floor
    // is held at 15 here so the scale cannot drift lower without this line being changed on purpose.
    expect(typography.body.fontSize).toBeGreaterThanOrEqual(15);
    expect(typography.bodyStrong.fontSize).toBeGreaterThanOrEqual(15);
    expect(typography.label.fontSize).toBeGreaterThanOrEqual(12);
    expect(typography.title.fontFamily).toMatch(/^Sora_/);
    expect(typography.body.fontFamily).toMatch(/^Manrope_/);
    // M24 S2: the small label is Manrope on the phone (it was JetBrains Mono in wide capitals).
    expect(typography.label.fontFamily).toMatch(/^Manrope_/);
    expect(typography.numeral.fontVariant).toContain('tabular-nums');
  });

  it('has the text sizes of M24 S2', () => {
    expect(typography.label).toEqual({
      fontFamily: 'Manrope_500Medium',
      fontSize: 13,
      lineHeight: 18,
    });
    expect([typography.numeral.fontSize, typography.numeral.lineHeight]).toEqual([22, 28]);
    expect(typography.numeral.fontFamily).toBe('Sora_300Light');
    expect([typography.section.fontSize, typography.section.lineHeight]).toEqual([17, 22]);
    expect([typography.body.fontSize, typography.body.lineHeight]).toEqual([15, 21]);
  });

  it('has the spacing steps of M24 S2', () => {
    expect(layout).toEqual({
      screen: 16,
      list: 12,
      section: 24,
      card: 16,
      tile: 12,
      title: 12,
      group: 12,
      line: 4,
      icon: 8,
      picture: 12,
      button: 8,
    });
    expect([radius.panel, radius.control]).toEqual([20, 14]);
  });

  it('gives every card 20 corners, 16 inside and 12 between its groups', () => {
    expect(cardShell(themes.light)).toMatchObject({ borderRadius: 20, padding: 16, gap: 12 });
  });

  it('a control is at least 48 high and the logo minimums come from the brand tokens', () => {
    expect(MIN_TARGET).toBeGreaterThanOrEqual(48);
    expect(logoRules.minLockupPx).toBe(96);
    expect(logoRules.minMonogramPx).toBe(24);
  });
});
