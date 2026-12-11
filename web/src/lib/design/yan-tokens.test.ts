import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor } from './contrast.ts';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const theme = read('../../app/yan-theme.css');
const fonts = read('../../app/yan-fonts.css');
const tokens = JSON.parse(read('../../../../skills/yan-crm-brand-guidelines/assets/tokens.json'));

type Theme = 'dark' | 'light';
type Roles = Record<string, string>;
const roles = tokens.color.roles as Record<Theme, Roles>;
const palette = tokens.color.palette as Record<string, string>;

// "inkMuted" → "ink-muted", as the CSS variables are named.
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const same = (a: string, b: string) => parseColor(a).join(',') === parseColor(b).join(',');

function block(selector: string): Record<string, string> {
  const m = theme.match(new RegExp(`${selector.replace(/[[\]"=]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`no ${selector} block`);
  return Object.fromEntries(
    [...(m[1] as string).matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((x) => [
      x[1],
      (x[2] as string).trim(),
    ]),
  );
}

describe('yan-theme.css against tokens.json', () => {
  it.each(Object.entries(palette))('palette %s is the guide colour', (name, hex) => {
    const m = theme.match(new RegExp(`--color-yan-${name}:\\s*([^;]+);`));
    expect(m, `--color-yan-${name} declared`).not.toBeNull();
    expect(same(m?.[1] as string, hex)).toBe(true);
  });

  it.each(['dark', 'light'] as const)('%s roles match tokens.json', (name) => {
    const css = block(`[data-theme="yan-${name}"]`);
    for (const [role, value] of Object.entries(roles[name])) {
      expect(css[`role-${kebab(role)}`], `${name} ${role}`).toBeDefined();
      expect(same(css[`role-${kebab(role)}`] as string, value), `${name} ${role}`).toBe(true);
    }
    // nothing in the CSS that tokens.json does not know
    expect(Object.keys(css).filter((k) => k.startsWith('role-'))).toHaveLength(
      Object.keys(roles[name]).length,
    );
  });

  it('every role has a utility colour that reads the variable', () => {
    for (const role of Object.keys(roles.dark)) {
      expect(theme).toContain(`--color-role-${kebab(role)}: var(--role-${kebab(role)});`);
    }
  });

  it('gradients are the three of the guide: cool to warm, three stops at most', () => {
    for (const [name, g] of Object.entries(
      tokens.color.gradient as Record<string, { stops: string[]; angle: string }>,
    )) {
      expect(g.stops.length).toBeLessThanOrEqual(3);
      const m = theme.match(new RegExp(`--gradient-${name}:\\s*linear-gradient\\(([^)]+)\\)`));
      expect(m, `--gradient-${name}`).not.toBeNull();
      const parts = (m as RegExpMatchArray)[1]?.split(',').map((s) => s.trim()) ?? [];
      expect(parts[0]).toBe(g.angle);
      expect(parts.slice(1).map((s) => parseColor(s).join(','))).toEqual(
        g.stops.map((s) => parseColor(s).join(',')),
      );
    }
    // Spectrum runs Blue → Violet → Rose and is never reversed.
    expect(tokens.color.gradient.spectrum.stops).toEqual([
      palette.blue,
      palette.violet,
      palette.rose,
    ]);
  });

  it('type and radius follow the guide', () => {
    expect(theme).toMatch(/--font-yan-display:\s*"Sora"/);
    expect(theme).toMatch(/--font-yan-text:\s*"Manrope"/);
    expect(theme).toMatch(/--font-yan-data:\s*"JetBrains Mono"/);
    expect(theme).toContain(`--radius-yan-control: ${tokens.radius.control}px;`);
    expect(theme).toContain(`--radius-yan-panel: ${tokens.radius.panel}px;`);
    // the label style: mono caps with +16 to 20% tracking
    expect(theme).toMatch(
      /@utility yan-label[\s\S]*?letter-spacing:\s*0\.18em;[\s\S]*?text-transform:\s*uppercase;/,
    );
  });

  it('adds no physical-direction utility and no second Spectrum use outside its utility', () => {
    expect(theme).not.toMatch(/\b(margin|padding)-(left|right)\b/);
    expect(theme.match(/var\(--gradient-spectrum\)/g)).toHaveLength(1);
  });
});

describe('contrast floor (R3 §7.7)', () => {
  const colorOf = (themeName: Theme, role: string) => {
    const value = roles[themeName][role] as string;
    return over(value, roles[themeName].page as string);
  };
  const hex = (rgb: readonly number[]) =>
    `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;

  it.each(tokens.color.textPairs as { theme: Theme; fg: string; bg: string; min: number }[])(
    '$theme: $fg on $bg is at least $min',
    ({ theme: t, fg, bg, min }) => {
      const ratio = contrast(hex(colorOf(t, fg)), hex(colorOf(t, bg)));
      expect(ratio, `${t} ${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(tokens.color.nonTextPairs as { theme: Theme; fg: string; bg: string; min: number }[])(
    '$theme: $fg against $bg is at least $min for borders and icons',
    ({ theme: t, fg, bg, min }) => {
      // a translucent border is composited over the very surface it sits on
      const ratio = contrast(roles[t][fg] as string, roles[t][bg] as string);
      expect(ratio, `${t} ${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(tokens.color.focusPairs as { theme: Theme; bg: string[]; min: number }[])(
    '$theme: the focus ring is at least 3:1 against every neighbour',
    ({ theme: t, bg, min }) => {
      for (const b of bg) {
        const ratio = contrast(hex(colorOf(t, 'focus')), hex(colorOf(t, b)));
        expect(ratio, `${t} focus on ${b} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
      }
    },
  );

  it('reproduces the guide table (p13) from the palette', () => {
    const c = (a: string, b: string) => contrast(palette[a] as string, palette[b] as string);
    const g = tokens.color.guideContrast as Record<
      string,
      { fg: string; bg: string; ratio: number }[]
    >;
    for (const row of [...(g.any ?? []), ...(g.bigTitlesOnly ?? []), ...(g.never ?? [])]) {
      expect(c(row.fg, row.bg), `${row.fg} on ${row.bg}`).toBeCloseTo(row.ratio, 0);
    }
    for (const row of g.any ?? []) expect(c(row.fg, row.bg)).toBeGreaterThanOrEqual(4.5);
    for (const row of g.bigTitlesOnly ?? []) expect(c(row.fg, row.bg)).toBeLessThan(4.5);
    for (const row of g.never ?? []) expect(c(row.fg, row.bg)).toBeLessThan(3);
  });

  it('no role pair used for text is one of the guide\'s "never for text" pairs', () => {
    const never = (tokens.color.guideContrast.never as { fg: string; bg: string }[]).map((r) =>
      `${palette[r.fg]}/${palette[r.bg]}`.toLowerCase(),
    );
    for (const p of tokens.color.textPairs as { theme: Theme; fg: string; bg: string }[]) {
      const pair = `${roles[p.theme][p.fg]}/${roles[p.theme][p.bg]}`.toLowerCase();
      expect(never, `${p.theme} ${p.fg}/${p.bg}`).not.toContain(pair);
    }
  });

  it('the Spectrum button label is Void (white fails the floor on every stop, R3 F2 and D3)', () => {
    const label = roles.dark.onAccent as string;
    expect(same(label, palette.void as string)).toBe(true);
    for (const stop of tokens.color.gradient.spectrum.stops as string[]) {
      expect(contrast(label, stop), `Void on ${stop}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.white as string, stop), `White on ${stop}`).toBeLessThan(4.5);
    }
  });

  it('Ember is never body text on a light ground (guide: 3.7 on White)', () => {
    expect(contrast(palette.ember as string, palette.white as string)).toBeLessThan(4.5);
    expect(roles.light.danger).toBe(palette.ember);
    // so no light text pair uses the danger role
    const used = (tokens.color.textPairs as { theme: Theme; fg: string }[])
      .filter((p) => p.theme === 'light')
      .map((p) => p.fg);
    expect(used).not.toContain('danger');
  });
});

describe('fonts', () => {
  const files = [...fonts.matchAll(/url\(\/fonts\/([^)]+)\)/g)].map((m) => m[1] as string);
  it('serves six self-hosted files and keeps the licence beside them', () => {
    expect(files).toHaveLength(6);
    for (const f of files) {
      expect(existsSync(new URL(`../../../public/fonts/${f}`, import.meta.url)), f).toBe(true);
    }
    expect(existsSync(new URL('../../../public/fonts/OFL.txt', import.meta.url))).toBe(true);
  });
  it('loads nothing from another origin and never fakes the system copy', () => {
    expect(fonts).not.toMatch(/https?:\/\//);
    expect(fonts).not.toMatch(/src:[^;]*local\(/);
  });
  it('lists exactly the three families of the guide', () => {
    const families = new Set([...fonts.matchAll(/font-family:\s*"([^"]+)"/g)].map((m) => m[1]));
    expect([...families].sort()).toEqual(['JetBrains Mono', 'Manrope', 'Sora']);
  });
});
