// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConvergenceOrbit } from './convergence-orbit.tsx';
import {
  LOCKUP,
  logoSize,
  MIN_LOCKUP_PX,
  MIN_MONOGRAM_PX,
  MONOGRAM,
  PREFERRED_LOCKUP_PX,
  UNIT_X,
} from './logo-metrics.ts';
import {
  CENTER,
  DEFAULT_REPEATS,
  HOLE,
  MAX_REPEATS,
  MAX_STROKE,
  MIN_REPEATS,
  MIN_STROKE,
  OFFSET,
  orbit,
  RX,
  RY,
  VIEW,
} from './orbit-geometry.ts';
import { YanLogo } from './yan-logo.tsx';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const logoDir = '../../../../skills/yan-crm-brand-guidelines/assets/logos/';
const measured = JSON.parse(read(`${logoDir}measurements.json`));
const source = read('../../../../docs/brand/yan-crm/logo/YAN-CRM-logo.svg');
const sourcePaths = [...source.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
const tokens = JSON.parse(read('../../../../skills/yan-crm-brand-guidelines/assets/tokens.json'));

const files = [
  'yan-logo-white',
  'yan-logo-indigo',
  'yan-monogram-white',
  'yan-monogram-indigo',
] as const;
const svg = (name: string) => read(`../../../public/brand/${name}.svg`);
const viewBox = (s: string) => (s.match(/viewBox="([^"]+)"/)?.[1] ?? '').split(' ').map(Number);

describe('derived logo files', () => {
  it('are the supplied artwork, not a redraw: same path data, six paths, one for the monogram', () => {
    expect(sourcePaths).toHaveLength(6);
    for (const f of ['yan-logo-white', 'yan-logo-indigo', 'yan-logo-black']) {
      const mine = [...read(`${logoDir}${f}.svg`).matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
      expect(mine, f).toEqual(sourcePaths);
    }
    for (const f of ['yan-monogram-white', 'yan-monogram-indigo']) {
      expect([...svg(f).matchAll(/ d="([^"]+)"/g)].map((m) => m[1])).toEqual([sourcePaths[0]]);
    }
  });

  it('have no background rectangle, gradient, stroke, filter or opacity, and only an allowed fill', () => {
    const allowed = (tokens.logo.allowedFills as string[]).map((c) => c.toLowerCase());
    for (const f of [...files, 'yan-logo-black'] as string[]) {
      const s = f === 'yan-logo-black' ? read(`${logoDir}${f}.svg`) : svg(f);
      expect(s, f).not.toMatch(/<rect|Gradient|stroke|filter|opacity|<style/i);
      const fills = [...s.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) =>
        (m[1] as string).toLowerCase(),
      );
      expect(fills.length, f).toBe(1);
      expect(allowed, f).toContain(fills[0]);
    }
    // white and indigo are the two on-screen tones: black is for one-colour print and is not served by the portal
    expect(svg('yan-logo-white')).toContain('#FFFEFF');
    expect(svg('yan-logo-indigo')).toContain('#292B6F');
  });

  it('keep the guide ratio: 1 : 2.18 on the baseline, and the tight viewBox holds the whole outline', () => {
    expect(measured.ratioOnBaseline).toBeGreaterThan(
      tokens.logo.lockupRatio - tokens.logo.ratioTolerance,
    );
    expect(measured.ratioOnBaseline).toBeLessThan(
      tokens.logo.lockupRatio + tokens.logo.ratioTolerance,
    );
    const [, , w, h] = viewBox(svg('yan-logo-white')) as number[];
    expect((w as number) / (h as number)).toBeGreaterThan(
      tokens.logo.lockupRatio - tokens.logo.ratioTolerance,
    );
    expect((w as number) / (h as number)).toBeLessThan(
      tokens.logo.lockupRatio + tokens.logo.ratioTolerance,
    );
  });

  it('match the constants the component uses', () => {
    const [, , w, h] = viewBox(svg('yan-logo-indigo'));
    expect([w, h]).toEqual([LOCKUP.width, LOCKUP.height]);
    const [, , mw, mh] = viewBox(svg('yan-monogram-white'));
    expect([mw, mh]).toEqual([MONOGRAM.width, MONOGRAM.height]);
    expect(UNIT_X).toBe(measured.unitX);
    expect(2 * UNIT_X).toBe(measured.clearSpace);
    expect(MIN_LOCKUP_PX).toBe(tokens.logo.minLockupPx);
    expect(PREFERRED_LOCKUP_PX).toBe(tokens.logo.preferredLockupPx);
    expect(MIN_MONOGRAM_PX).toBe(tokens.logo.minMonogramPx);
  });
});

describe('logoSize', () => {
  it('draws the lockup from 96 px up and reserves 2X clear space at that scale', () => {
    const a = logoSize('lockup', PREFERRED_LOCKUP_PX);
    expect(a.variant).toBe('lockup');
    expect(a.width / a.height).toBeCloseTo(LOCKUP.width / LOCKUP.height, 5);
    expect(a.clearSpace).toBeCloseTo((2 * UNIT_X * PREFERRED_LOCKUP_PX) / LOCKUP.width, 5);
    expect(logoSize('lockup', MIN_LOCKUP_PX).variant).toBe('lockup');
    // at the artwork's own scale the clear space is exactly the measured 2X
    expect(logoSize('lockup', LOCKUP.width).clearSpace).toBeCloseTo(measured.clearSpace, 5);
  });

  it('swaps to the monogram under 96 px and never goes under 24 px', () => {
    expect(logoSize('lockup', 95).variant).toBe('monogram');
    expect(logoSize('lockup', 57).variant).toBe('monogram'); // the old rail wordmark, 26 px high
    expect(logoSize('monogram', 10).width).toBe(MIN_MONOGRAM_PX);
    expect(logoSize('lockup', 20).width).toBe(MIN_MONOGRAM_PX);
    expect(logoSize('monogram', 40).width).toBe(40);
    expect(() => logoSize('lockup', 0)).toThrow();
  });
});

describe('<YanLogo>', () => {
  it('serves the white or indigo file with the catalog label as its name', () => {
    const { container } = render(<YanLogo tone="white" width={260} label="YAN CRM" />);
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/brand/yan-logo-white.svg');
    expect(img?.getAttribute('alt')).toBe('YAN CRM');
    expect(Number(img?.getAttribute('width'))).toBe(260);
  });

  it('uses the monogram file under the minimum, and the indigo tone on request', () => {
    const { container } = render(<YanLogo tone="indigo" width={60} label="YAN CRM" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      '/brand/yan-monogram-indigo.svg',
    );
    expect(container.querySelector('[data-logo]')?.getAttribute('data-logo')).toBe('monogram');
  });

  it('pads by the clear space only when asked', () => {
    const none = renderToStaticMarkup(<YanLogo tone="white" width={200} label="x" />);
    const some = renderToStaticMarkup(<YanLogo tone="white" width={200} label="x" clearSpace />);
    expect(none).toContain('padding:0');
    expect(some).not.toContain('padding:0');
    expect(some).toContain(`padding:${logoSize('lockup', 200).clearSpace}px`);
  });
});

describe('Convergence orbit', () => {
  it('keeps 36 to 96 strokes, 72 by default, spread evenly round the point', () => {
    expect(orbit().repeats).toBe(DEFAULT_REPEATS);
    expect(orbit(1).repeats).toBe(MIN_REPEATS);
    expect(orbit(500).repeats).toBe(MAX_REPEATS);
    const o = orbit(40);
    expect(o.rotations).toHaveLength(40);
    expect(new Set(o.rotations).size).toBe(40);
    expect(o.rotations[1]).toBeCloseTo(9, 9);
    expect(o.rotations.at(-1)).toBeCloseTo(351, 9);
  });

  it('is a hairline of 1 to 1.5 px', () => {
    expect(orbit(72, 0.2).stroke).toBe(MIN_STROKE);
    expect(orbit(72, 9).stroke).toBe(MAX_STROKE);
    expect(MIN_STROKE).toBe(tokens.convergence.strokeMin);
    expect(MAX_STROKE).toBe(tokens.convergence.strokeMax);
    expect(MIN_REPEATS).toBe(tokens.convergence.repeatsMin);
    expect(MAX_REPEATS).toBe(tokens.convergence.repeatsMax);
  });

  it('leaves the centre empty: no stroke comes nearer than HOLE', () => {
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 20000; i++) {
      const t = (i / 20000) * 2 * Math.PI;
      const x = OFFSET + RX * Math.cos(t);
      const y = RY * Math.sin(t);
      nearest = Math.min(nearest, Math.hypot(x, y));
    }
    expect(nearest).toBeGreaterThanOrEqual(HOLE - 0.5);
    expect(HOLE).toBeGreaterThanOrEqual(VIEW * 0.1);
  });

  it('bleeds off the edge of its drawing', () => {
    expect(CENTER + OFFSET + RX).toBeGreaterThan(VIEW);
  });

  it('renders the Spectrum stops in order, one ellipse per repeat, hidden and still', () => {
    const html = renderToStaticMarkup(<ConvergenceOrbit repeats={48} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html.match(/<ellipse/g)).toHaveLength(48);
    const stops = [...html.matchAll(/stop-color="var\(--color-yan-(\w+)\)"/g)].map((m) => m[1]);
    expect(stops).toEqual(['blue', 'violet', 'rose']);
    expect(html).not.toMatch(/<animate|animateTransform|<style/);
  });
});
