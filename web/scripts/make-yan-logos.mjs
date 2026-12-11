// Derives the YAN CRM logo files from the brand team's supplied artwork, by script and never by hand-redrawing
// (docs/specs/R3-yan-crm-rebrand.md §8.2). No new dependency: a small path reader for the bounding boxes, and the
// Chromium that Playwright already brings for the PNGs (same approach as trim-logo.mjs).
//   node scripts/make-yan-logos.mjs
//
// Input:  docs/brand/yan-crm/logo/YAN-CRM-logo.svg   (1920x1080, white artwork on an Indigo rectangle; six paths)
// Output: skills/yan-crm-brand-guidelines/assets/logos/   every file below
//         web/public/brand/                               the SVGs and the two lockup PNGs the portal serves
//
// The Y is the first of the six paths, so the monogram is the first path alone. It is DERIVED artwork: the brand team
// has not supplied a monogram, so it needs their approval before it ships (spec F6). Icons are only written to the
// skill folder here; they replace src/app/icon.png and apple-icon.png in step P4, not now.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = resolve(root, 'docs/brand/yan-crm/logo/YAN-CRM-logo.svg');
const skillLogos = resolve(root, 'skills/yan-crm-brand-guidelines/assets/logos');
const publicBrand = resolve(root, 'web/public/brand');

const WHITE = '#FFFEFF';
const INDIGO = '#292B6F';
const BLACK = '#000000';

// ---------- path reading: bounding box of the DRAWN outline (control points of a curve can lie outside it) ----------

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Z: 0 };

function parse(d) {
  const out = [];
  const re = /([MmLlHhVvCcSsZz])([^MmLlHhVvCcSsZz]*)/g;
  for (const [, cmd, rest] of d.matchAll(re)) {
    const nums = (rest.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const n = ARGS[cmd.toUpperCase()];
    if (n === undefined) throw new Error(`unsupported path command ${cmd}`);
    if (n === 0) {
      out.push([cmd]);
      continue;
    }
    if (nums.length % n !== 0) throw new Error(`bad argument count for ${cmd}`);
    for (let i = 0; i < nums.length; i += n) {
      // After the first pair an M repeats as L (SVG rule).
      const c = i > 0 && cmd === 'M' ? 'L' : i > 0 && cmd === 'm' ? 'l' : cmd;
      out.push([c, ...nums.slice(i, i + n)]);
    }
  }
  return out;
}

function cubicExtrema(p0, p1, p2, p3) {
  // Roots of the derivative of one coordinate of a cubic Bezier, plus the end points.
  const vals = [p0, p3];
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const at = (t) =>
    (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3;
  const ts = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) ts.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      ts.push((-b + s) / (2 * a), (-b - s) / (2 * a));
    }
  }
  for (const t of ts) if (t > 0 && t < 1) vals.push(at(t));
  return vals;
}

function bbox(d) {
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastC2 = null;
  const xs = [];
  const ys = [];
  const add = (px, py) => {
    xs.push(px);
    ys.push(py);
  };
  for (const [cmd, ...a] of parse(d)) {
    const rel = cmd === cmd.toLowerCase();
    const k = cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    if (k === 'M') {
      x = ox + a[0];
      y = oy + a[1];
      sx = x;
      sy = y;
      add(x, y);
      lastC2 = null;
    } else if (k === 'L') {
      x = ox + a[0];
      y = oy + a[1];
      add(x, y);
      lastC2 = null;
    } else if (k === 'H') {
      x = ox + a[0];
      add(x, y);
      lastC2 = null;
    } else if (k === 'V') {
      y = oy + a[0];
      add(x, y);
      lastC2 = null;
    } else if (k === 'C' || k === 'S') {
      let c1x;
      let c1y;
      let rest;
      if (k === 'C') {
        c1x = ox + a[0];
        c1y = oy + a[1];
        rest = a.slice(2);
      } else {
        c1x = lastC2 ? 2 * x - lastC2[0] : x;
        c1y = lastC2 ? 2 * y - lastC2[1] : y;
        rest = a;
      }
      const c2x = ox + rest[0];
      const c2y = oy + rest[1];
      const ex = ox + rest[2];
      const ey = oy + rest[3];
      xs.push(...cubicExtrema(x, c1x, c2x, ex));
      ys.push(...cubicExtrema(y, c1y, c2y, ey));
      lastC2 = [c2x, c2y];
      x = ex;
      y = ey;
    } else if (k === 'Z') {
      x = sx;
      y = sy;
      lastC2 = null;
    }
  }
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

function union(boxes) {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------- read the supplied file ----------

const svg = readFileSync(source, 'utf8');
const paths = [...svg.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
if (paths.length !== 6) throw new Error(`expected 6 paths (Y A N C R M), found ${paths.length}`);
const boxes = paths.map(bbox);
const lockup = union(boxes);
const mono = boxes[0];
// X, the unit of the guide's construction grid, is the cap height of the CRM descriptor: the drawn height of R.
const X = boxes[4].h;

// The round C dips a few units below the baseline the flat letters (Y N R M) share; the guide's 1 : 2.18 is measured on
// that baseline, so both ratios are kept. The viewBox uses the full drawn outline so nothing is clipped.
const baseBottom = Math.max(...[0, 2, 4, 5].map((i) => boxes[i].y + boxes[i].h));
const r1 = (n) => Math.round(n * 10) / 10;
const num = (n) => String(r1(n));
const viewBox = (b) => `${num(b.x)} ${num(b.y)} ${num(b.w)} ${num(b.h)}`;

function vector(box, fill, used, title) {
  const body = used.map((d) => `<path fill-rule="evenodd" d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox(box)}" fill="${fill}" role="img"><title>${title}</title>${body}</svg>\n`;
}

mkdirSync(skillLogos, { recursive: true });
mkdirSync(publicBrand, { recursive: true });
const write = (name, data, publish) => {
  writeFileSync(resolve(skillLogos, name), data);
  if (publish) writeFileSync(resolve(publicBrand, name), data);
};

write('yan-logo-white.svg', vector(lockup, WHITE, paths, 'YAN CRM'), true);
write('yan-logo-indigo.svg', vector(lockup, INDIGO, paths, 'YAN CRM'), true);
write('yan-logo-black.svg', vector(lockup, BLACK, paths, 'YAN CRM'), false); // one-colour print only
write('yan-monogram-white.svg', vector(mono, WHITE, [paths[0]], 'YAN CRM'), true);
write('yan-monogram-indigo.svg', vector(mono, INDIGO, [paths[0]], 'YAN CRM'), true);

const measurements = {
  source: 'docs/brand/yan-crm/logo/YAN-CRM-logo.svg',
  note: 'Measured on the drawn outline, not on the path control points. Unit X = cap height of the CRM descriptor.',
  lockup: { x: r1(lockup.x), y: r1(lockup.y), width: r1(lockup.w), height: r1(lockup.h) },
  ratio: Math.round((lockup.w / lockup.h) * 1000) / 1000,
  ratioOnBaseline: Math.round((lockup.w / (baseBottom - lockup.y)) * 1000) / 1000,
  monogram: { x: r1(mono.x), y: r1(mono.y), width: r1(mono.w), height: r1(mono.h) },
  unitX: r1(X),
  clearSpace: r1(2 * X),
  clearSpaceOfLockupHeight: Math.round(((2 * X) / lockup.h) * 1000) / 1000,
  minLockupPx: 96,
  preferredLockupPx: 260,
  minMonogramPx: 24,
};
writeFileSync(
  resolve(skillLogos, 'measurements.json'),
  `${JSON.stringify(measurements, null, 2)}\n`,
);

// ---------- PNGs through Chromium ----------

const browser = await chromium.launch();
try {
  const page = await browser.newPage();

  async function png(width, height, html, { transparent }) {
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:${transparent ? 'transparent' : INDIGO}">${html}</body></html>`,
    );
    const data = await page.screenshot({
      type: 'png',
      omitBackground: transparent,
      clip: { x: 0, y: 0, width, height },
    });
    return data;
  }

  const inline = (fill, box, used, w, h) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox(box)}" fill="${fill}">${used
      .map((d) => `<path fill-rule="evenodd" d="${d}"/>`)
      .join('')}</svg>`;

  // Lockup for email and other raster fallbacks: 320 px wide (160 px at 2x), transparent.
  const LW = 320;
  const LH = Math.round(LW / (lockup.w / lockup.h));
  for (const [name, fill] of [
    ['yan-logo-white@2x.png', WHITE],
    ['yan-logo-indigo@2x.png', INDIGO],
  ]) {
    const data = await png(LW, LH, inline(fill, lockup, paths, LW, LH), {
      transparent: true,
    });
    write(name, data, true);
  }

  // App icon master: white Y on Yan Indigo, no wordmark, no gradient, no transparency; the Y is 48% of the width and
  // optically centred (guide p21). Smaller sizes are exported from the same drawing.
  async function icon(size) {
    const yw = size * 0.48;
    const yh = yw * (mono.h / mono.w);
    const left = (size - yw) / 2;
    const top = (size - yh) / 2;
    const html = `<div style="position:absolute;left:${left}px;top:${top}px">${inline(WHITE, mono, [paths[0]], yw, yh)}</div>`;
    return png(size, size, html, { transparent: false });
  }
  for (const size of [1024, 512, 180]) {
    writeFileSync(resolve(skillLogos, `yan-app-icon-${size}.png`), await icon(size));
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify(measurements, null, 2));
