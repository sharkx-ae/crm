import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The portal tokens (R3 P3–P8): globals.css holds the YAN CRM radii, shadows, type and focus defaults; the palette
// and theme roles live in yan-theme.css (checked against tokens.json by yan-tokens.test.ts).

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const css = read('../../app/globals.css');
const layout = read('../../app/[locale]/layout.tsx');
const theme = read('../../app/yan-theme.css');
const tokens = JSON.parse(read('../../../../skills/yan-crm-brand-guidelines/assets/tokens.json'));

const declared = [...css.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => ({
  name: m[1] as string,
  value: (m[2] as string).trim(),
}));
const kebab = (x: string) => x.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);

describe('globals.css tokens', () => {
  it('has no SHARKX colour tokens left: components use roles and the palette', () => {
    expect(css).not.toMatch(/--color-sx-/);
    expect(css).not.toMatch(/Sharp Sans/);
    // the Sora headings and the Spectrum fill come from the theme layer
    expect(theme).toContain('--font-yan-display');
    expect(theme).toContain('@utility bg-spectrum');
  });

  it('every role the roles utilities read exists in both themes of tokens.json', () => {
    const used = [...theme.matchAll(/--color-role-[a-z-]+:\s*var\(--(role-[a-z-]+)\)/g)].map(
      (m) => m[1] as string,
    );
    expect(used.length).toBeGreaterThanOrEqual(15);
    for (const role of used) {
      for (const t of ['dark', 'light']) {
        const key = Object.keys(tokens.color.roles[t]).find((k) => `role-${kebab(k)}` === role);
        expect(key, `${role} in tokens.json (${t})`).toBeDefined();
      }
    }
  });

  it('shadows are a flat glass edge and one soft floating shadow', () => {
    expect(declared.filter((x) => x.name.startsWith('shadow-sx'))).toHaveLength(2);
    expect(declared.find((d) => d.name === 'shadow-sx')?.value).toBe('0 0 #0000');
    expect(declared.find((d) => d.name === 'shadow-sx-md')?.value).toMatch(
      /^0 8px 24px rgb\(0 0 0/,
    );
  });

  it('is dark by default: the root carries the dark theme, nothing forces light', () => {
    // dark until the person picks light: the layout reads the saved choice and falls back to the default (lib/theme.ts)
    expect(layout).toMatch(/<html[^>]*data-theme={themeAttr\(theme\)}/);
    expect(layout).toContain('parseTheme(');
    expect(theme).toMatch(/\[data-theme="yan-dark"\]\s*\{\s*color-scheme:\s*dark;/);
    expect(css).not.toMatch(/light-dark\(/);
    expect(css).not.toMatch(/color-scheme:\s*light/);
  });

  it('uses the YAN font stacks and radii', () => {
    const get = (n: string) => declared.find((d) => d.name === n)?.value;
    expect(get('font-sans')).toMatch(/^"Manrope",\s*"Segoe UI"/);
    expect(get('font-ar')).toMatch(/^"GE Flow"/);
    expect(get('radius-card')).toBe(`${tokens.radius.panel}px`);
    expect(get('radius-tile')).toBe(`${tokens.radius.panel}px`);
    for (const n of ['radius-btn', 'radius-button', 'radius-field']) {
      expect(get(n), n).toBe(`${tokens.radius.control}px`);
    }
    expect(get('rail-w')).toBe('72px');
    expect(get('side-w')).toBe('248px');
    expect(get('top-h')).toBe('56px');
  });

  it('sets headings and numerals in Sora, and the focus ring on the role', () => {
    expect(css).toMatch(
      /@utility font-heading\s*\{\s*font-family:\s*var\(--font-yan-display\);\s*font-weight:\s*600;/,
    );
    expect(css).toMatch(
      /@utility font-numeral\s*\{\s*font-family:\s*var\(--font-yan-display\);\s*font-weight:\s*300;/,
    );
    expect(css).toMatch(/outline:\s*3px solid var\(--role-focus\)/);
  });

  it('gives every focusable element the brand ring by default, below the utilities', () => {
    // Without a baseline a bare link (the first cell of a table row) shows the browser's 1px outline.
    const base = css.match(/@layer base\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(base, 'a baseline rule inside @layer base').toMatch(/:focus-visible\s*\{/);
    for (const el of ['a[href]', 'button', 'input', 'select', 'textarea'])
      expect(base).toContain(el);
    expect(base).toMatch(/outline:\s*3px solid var\(--role-focus\)/);
    // programmatic focus targets (dialog, toast viewport, tab panel) are not tab stops and draw no ring
    expect(base).toContain('[tabindex]:not([tabindex="-1"])');
    // Unlayered, it would beat every Tailwind utility (the Tabs' inset ring offset, outline-none on menu items).
    const unlayered = css.replace(/@layer base\s*\{[\s\S]*?\n\}/, '');
    expect(unlayered).not.toMatch(/:where\([\s\S]*?\)\s*:focus-visible/);
  });

  it('keeps reduced motion above the animate utilities, with the reason on record', () => {
    // !important is load-bearing here (see the comment in globals.css). Each one carries its own biome-ignore with a
    // reason, so Biome's warning stays silent and nobody "fixes" it by deleting the declaration.
    const lines = css.replaceAll('\r\n', '\n').split('\n');
    const important = lines.flatMap((line, i) =>
      /^\s*[a-z-]+:\s*[^;]*!important/.test(line) ? [i] : [],
    );
    expect(important.length, 'animation and transition').toBe(2);
    expect(css).toMatch(/animation:\s*none !important/);
    expect(css).toMatch(/transition:\s*none !important/);
    for (const i of important) {
      expect(lines[i - 1], `line ${i + 1} needs a biome-ignore with a reason`).toMatch(
        /biome-ignore lint\/complexity\/noImportantStyles: \S/,
      );
    }
  });
});
