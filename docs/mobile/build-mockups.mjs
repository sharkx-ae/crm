// Builds docs/mobile/mockups.html from mockups.template.html: the brand tokens (tokens.json, both themes) and the three
// typefaces (web/public/fonts, base64) are injected, so the review page stays one self-contained file and the colours
// are the real ones. The newer screens live in mockups.screens.js; the platform marks come from the web app. Run after a token change: node docs/mobile/build-mockups.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE_MARKS } from '../../web/src/components/leads/source-marks.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const tokens = JSON.parse(readFileSync(join(root, 'skills/yan-crm-brand-guidelines/assets/tokens.json'), 'utf8'));
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const roles = (theme) => Object.entries(tokens.color.roles[theme]).map(([k, v]) => `--${kebab(k)}:${v}`);
const palette = Object.entries(tokens.color.palette).map(([k, v]) => `--${k}:${v}`);
// The review page stays dark; a phone is light, as the app starts (M24), unless its Theme switch says Dark.
const tokensCss = `:root{${[...palette, ...roles('dark')].join(';')}}.phone.light{${roles('light').join(';')}}`;

const svg = (file) => {
  const x = readFileSync(join(root, 'skills/yan-crm-brand-guidelines/assets/logos', file), 'utf8');
  return {
    vb: /viewBox="([^"]+)"/.exec(x)[1].split(/\s+/).map(Number),
    d: [...x.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1]),
  };
};
const mono = svg('yan-monogram-white.svg');
const lock = svg('yan-logo-white.svg');
const tokensJs = `const MONO=${JSON.stringify({ vb: mono.vb, d: mono.d[0] })};const LOCK=${JSON.stringify(lock)};`;

const font = (family, file) => {
  const b64 = readFileSync(join(root, 'web/public/fonts', file)).toString('base64');
  return `@font-face{font-family:'${family}';font-weight:100 800;font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2')}`;
};
const fontsCss = [
  font('Sora', 'sora-latin-wght.woff2'),
  font('Manrope', 'manrope-latin-wght.woff2'),
  font('JetBrains Mono', 'jetbrains-mono-latin-wght.woff2'),
].join('\n');

const html = readFileSync(join(here, 'mockups.template.html'), 'utf8')
  .replace('/*__FONTS__*/', fontsCss)
  .replace('/*__TOKENS__*/', tokensCss)
  .replace('/*__TOKENS_JS__*/', () => tokensJs)
  .replace('/*__MARKS_JS__*/', () => `const MARKS=${JSON.stringify(SOURCE_MARKS)};`)
  .replace('/*__SCREENS__*/', () => readFileSync(join(here, 'mockups.screens.js'), 'utf8'));
writeFileSync(join(here, 'mockups.html'), html);
console.log(`mockups.html written (${(html.length / 1024).toFixed(0)} KB)`);
