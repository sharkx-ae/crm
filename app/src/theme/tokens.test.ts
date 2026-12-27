import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor } from './contrast.ts';
import { colors, MIN_TARGET, radius, typography } from './theme.ts';
import {
  darkRoles,
  focusPairs,
  gradients,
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

const roles = darkRoles as Record<string, string>;
const hex = ([r, g, b]: readonly number[]) =>
  `#${[r, g, b].map((c) => (c as number).toString(16).padStart(2, '0')).join('')}`;
// A translucent role (hover, line, scrim) is judged over the page it sits on.
const solid = (role: string) => hex(over(roles[role] as string, roles.page as string));

describe('generated tokens', () => {
  it('are the brand skill tokens, unchanged', () => {
    expect(palette).toEqual(source.color.palette);
    expect(darkRoles).toEqual(source.color.roles.dark);
    expect(gradients).toEqual(source.color.gradient);
    expect(radiusTokens).toEqual({ control: 14, panel: 20 });
  });

  it('the theme exposes every dark role and the palette, nothing invented', () => {
    for (const [role, value] of Object.entries(darkRoles)) {
      expect(colors[role as keyof typeof darkRoles]).toBe(value);
    }
    expect(colors.yan).toEqual(palette);
    expect(radius.control).toBe(14);
    expect(radius.panel).toBe(20);
  });
});

describe('contrast of the dark roles (the only theme in v1)', () => {
  it.each(textPairs.map((p) => [p.fg, p.bg, p.min] as const))(
    'text %s on %s is at least %s',
    (fg, bg, min) => {
      const ratio = contrast(solid(fg), solid(bg));
      expect(ratio, `${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(nonTextPairs.map((p) => [p.fg, p.bg, p.min] as const))(
    'non-text %s against %s is at least %s',
    (fg, bg, min) => {
      const ratio = contrast(solid(fg), solid(bg));
      expect(ratio, `${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
    },
  );

  it('the focus ring is at least 3:1 on every surface', () => {
    for (const pair of focusPairs) {
      for (const bg of pair.bg) {
        expect(contrast(solid('focus'), solid(bg))).toBeGreaterThanOrEqual(pair.min);
      }
    }
  });

  it('the primary button label is Deep Void and passes 4.5 on every Spectrum stop (white would not)', () => {
    expect(parseColor(roles.onAccent as string)).toEqual(parseColor(palette.void));
    for (const stop of gradients.spectrum.stops) {
      expect(contrast(roles.onAccent as string, stop)).toBeGreaterThanOrEqual(4.5);
    }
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
    expect(typography.label.fontFamily).toMatch(/^JetBrainsMono_/);
    expect(typography.numeral.fontVariant).toContain('tabular-nums');
  });

  it('a control is at least 48 high and the logo minimums come from the brand tokens', () => {
    expect(MIN_TARGET).toBeGreaterThanOrEqual(48);
    expect(logoRules.minLockupPx).toBe(96);
    expect(logoRules.minMonogramPx).toBe(24);
  });
});
