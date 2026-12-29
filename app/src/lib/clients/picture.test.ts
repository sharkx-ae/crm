import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearForSignOut } from '../data/store-registry.ts';
import { faviconCache, pictureOf } from './favicon.ts';
import { pngFromIco } from './ico.ts';
import { safeSvg } from './svg.ts';

// M24 S7: a client project's icon as on the web. The files come from client websites, so most of this is about files
// that must not be drawn.

const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => be32(n).reverse();
const name4 = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** A PNG as far as the ICO reader looks: the signature and the IHDR chunk. */
const png = (side: number): number[] => [
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  ...be32(13),
  ...name4('IHDR'),
  ...be32(side),
  ...be32(side),
  ...[8, 6, 0, 0, 0],
  ...be32(0),
];
const bitmap = [...le32(40), ...new Array<number>(60).fill(0)];

function ico(...images: number[][]): Uint8Array {
  let offset = 6 + images.length * 16;
  const table = images.flatMap((image) => {
    const entry = [16, 16, 0, 0, 1, 0, 32, 0, ...le32(image.length), ...le32(offset)];
    offset += image.length;
    return entry;
  });
  return Uint8Array.from([0, 0, 1, 0, images.length, 0, ...table, ...images.flat()]);
}

const base64 = (bytes: Uint8Array | string) => Buffer.from(bytes).toString('base64');
const svgOf = (inside: string, attrs = 'viewBox="0 0 16 16"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inside}</svg>`;
const DOT = '<circle cx="8" cy="8" r="6" fill="red"/>';

describe('ICO', () => {
  it('draws the biggest PNG inside, also beside bitmaps', () => {
    const file = ico(png(16), bitmap, png(48), png(32));
    expect([...(pngFromIco(file) ?? [])]).toEqual(png(48));
    expect(pictureOf({ mediaType: 'image/x-icon', bytes: base64(file) })).toEqual({
      kind: 'image',
      uri: `data:image/png;base64,${base64(Uint8Array.from(png(48)))}`,
    });
  });

  it('an old ICO without a PNG keeps the initials', () => {
    expect(pngFromIco(ico(bitmap, bitmap))).toBeNull();
  });

  it('a broken ICO keeps the initials and never throws', () => {
    const good = ico(png(32));
    const patched = (at: number, ...bytes: number[]) => {
      const copy = good.slice();
      copy.set(bytes, at);
      return copy;
    };
    const broken = [
      new Uint8Array(),
      good.slice(0, 5),
      good.slice(0, 20), // the table stops
      good.slice(0, good.length - 1), // the picture stops
      patched(0, 1), // not an ICO
      patched(4, 0, 0), // no picture
      patched(4, 255, 255), // more pictures than the file holds
      patched(14, 255, 255, 255, 255), // a size past the end
      patched(18, 255, 255, 255, 255), // a start past the end
      patched(18, 0, 0, 0, 0), // a start inside the table
      patched(22 + 8, 0, 0, 0, 12), // not an IHDR chunk
      patched(22 + 16, 0, 0, 0, 0), // no width
    ];
    for (const file of broken) expect(pngFromIco(file)).toBeNull();
  });

  it('survives random bytes behind a real header', () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed & 255;
    };
    for (let round = 0; round < 500; round += 1) {
      const file = Uint8Array.from({ length: next() + next() }, next);
      file.set([0, 0, 1, 0, next() % 8, 0].slice(0, file.length));
      expect(() => pngFromIco(file)).not.toThrow();
    }
  });
});

describe('SVG', () => {
  it('draws a plain icon', () => {
    expect(safeSvg(svgOf(`<title>Logo</title>${DOT}<path d="M1 1h4v4H1z"/>`))).toBe(
      '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="red"></circle><path d="M1 1h4v4H1z"></path></svg>',
    );
  });

  it('draws what an editor writes around the shapes', () => {
    const file = `<?xml version="1.0" encoding="UTF-8"?><!-- by an editor -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="urn:x" width="64px" height="64" inkscape:export-filename="C:\\a.png">
  <metadata><rdf:RDF xmlns:rdf="urn:r"/></metadata>
  <style>/* note */ .a{fill:navy;stroke-width:thin} @media (prefers-color-scheme: dark){ .a{fill:white} }</style>
  <rect class="a" width="64" height="64"/>
</svg>`;
    const out = safeSvg(file);
    expect(out).toContain('viewBox="0 0 64 64"');
    expect(out).toContain('<rect width="64" height="64" fill="navy"></rect>');
    expect(out).not.toMatch(/style|class|metadata|inkscape|white|thin/);
  });

  it('keeps a mask that works by its alpha', () => {
    const mask = '<mask id="m" style="mask-type:alpha"><rect width="8" height="8"/></mask>';
    const out = safeSvg(svgOf(`${mask}<rect width="8" height="8" mask="url(#m)"/>`));
    expect(out).toContain('<mask id="m" mask-type="alpha">');
  });

  it('keeps an emoji icon', () => {
    const out = safeSvg(svgOf('<text y=".9em" font-size="90">🚀</text>', 'viewBox="0 0 100 100"'));
    expect(out).toContain('<text y=".9em" font-size="90">🚀</text>');
  });

  it('copies the stops of the gradient another gradient points at', () => {
    const out = safeSvg(
      svgOf(
        `<defs><linearGradient id="one"><stop offset="0" stop-color="red"/></linearGradient>
         <linearGradient id="two" xlink:href="#one" x2="1"/></defs><rect width="8" height="8" fill="url('#two')"/>`,
      ),
    );
    expect(out).toContain(
      '<linearGradient x2="1" id="two"><stop offset="0" stop-color="red"></stop></linearGradient>',
    );
    expect(out).toContain('fill="url(#two)"');
  });

  it('refuses a script, in any dress', () => {
    for (const inside of [
      '<script>alert(1)</script>',
      '<g><foo><SCRIPT xmlns="urn:x"/></foo></g>',
      '<svg:script/>',
      '<rect onload="x()" width="4" height="4"/>',
      '<foreignObject><div/></foreignObject>',
      '<a href="javascript:x()"><rect width="4" height="4"/></a>',
      '<rect width="4" height="4" style="fill:expression(x)"/>',
    ]) {
      expect(safeSvg(svgOf(`${DOT}${inside}`)), inside).toBeNull();
    }
  });

  it('refuses a picture or anything else from outside', () => {
    for (const inside of [
      '<image href="https://x.test/a.png" width="8" height="8"/>',
      '<image xlink:href="//x.test/a.png" width="8" height="8"/>',
      '<image href="a.png" width="8" height="8"/>',
      '<image href="data:image/svg+xml;base64,PHN2Zz4=" width="8" height="8"/>',
      '<image href="&#104;ttps://x.test/a.png"/>',
      '<use href="https://x.test/a.svg#icon"/>',
      '<feImage href="#x"/>',
      '<rect width="4" height="4" fill="url(https://x.test/g.svg#g)"/>',
      '<rect width="4" height="4" style="fill:url(\'https://x.test/g\')"/>',
      '<rect width="4" height="4" style="fill:u\\72l(https://x.test/g)"/>',
      '<style>@import "https://x.test/a.css";</style>',
      '<style><![CDATA[ rect{fill:url(https://x.test/g)} ]]></style>',
      '<g xml:base="https://x.test/"/>',
    ]) {
      expect(safeSvg(svgOf(`${DOT}${inside}`)), inside).toBeNull();
    }
    const doctype = '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>';
    expect(safeSvg(`${doctype}${svgOf(DOT)}`)).toBeNull();
    expect(safeSvg(`<?xml-stylesheet href="https://x.test/a.css"?>${svgOf(DOT)}`)).toBeNull();
  });

  it('keeps a picture that is inside the file', () => {
    const inside = '<image href="data:image/png;base64,iVBO\n Rw0=" width="8" height="8"/>';
    expect(safeSvg(svgOf(inside))).toContain('href="data:image/png;base64,iVBORw0="');
  });

  it('refuses a file over 100 kB', () => {
    const of = (size: number) => svgOf(`${DOT}<!--${'x'.repeat(size - svgOf(DOT).length - 7)}-->`);
    const draw = (size: number) =>
      pictureOf({ mediaType: 'image/svg+xml', bytes: base64(of(size)) });
    expect(draw(100 * 1024)).toMatchObject({ kind: 'svg' });
    expect(draw(100 * 1024 + 1)).toBeNull();
  });

  it('refuses what is broken or would draw nothing', () => {
    for (const file of [
      '',
      'not a picture',
      '<html><body/></html>',
      '<svg viewBox="0 0 16 16"><rect></svg>',
      '<svg viewBox="0 0 16 16"/>',
      svgOf('<title>only words</title>'),
      svgOf('<defs><rect width="4" height="4"/></defs>'),
      svgOf('<rect width="4" height="4" fill="none"/>'),
      svgOf('<rect width="4" height="4" fill="url(#gone)"/>'),
      svgOf(DOT, ''), // no size at all
      svgOf(`${DOT}<svg viewBox="0 0 1 1"/>`),
      svgOf(`${DOT}<text>a & b</text>`),
    ]) {
      expect(safeSvg(file), file).toBeNull();
    }
    expect(pictureOf({ mediaType: 'image/svg+xml', bytes: '!!!' })).toBeNull();
    const notUtf8 = base64(Uint8Array.from([0x3c, 0xff, 0x3e]));
    expect(pictureOf({ mediaType: 'image/svg+xml', bytes: notUtf8 })).toBeNull();
  });

  it('refuses path data and points the phone would stop on', () => {
    for (const d of [
      '1 1',
      'L1 1',
      'M1',
      'M1 1 L',
      'M1 1 2',
      'M0 0z1 1',
      'M. 1',
      'M1e 1',
      'M1e+ 1',
      'M1e99 1',
      'M0 0A1 1 0 2 0 1 1',
      'M0 0 R1 1',
      'M1,,2',
      'M0 0A1 1 0 0 , 1 1 1',
      'M0 0A1 1 0 0 1 , 1 1',
    ]) {
      expect(safeSvg(svgOf(`<path d="${d}"/>`)), d).toBeNull();
    }
    for (const d of ['M1,2L3-4', 'm.5.5 1 1z', 'M0 0a1 1 0 011 1', 'M1e-3 2E+2Z M0 0']) {
      expect(safeSvg(svgOf(`<path d="${d}"/>`)), d).not.toBeNull();
    }
    expect(safeSvg(svgOf('<polygon points="0,0 4,0 4"/>'))).toBeNull();
    expect(safeSvg(svgOf('<polygon points="0,0 4-1 4,4"/>'))).toContain('points="0 0 4 -1 4 4"');
  });

  it('leaves out a value the phone would throw on', () => {
    const out = safeSvg(
      svgOf(
        '<rect width="auto" height="8" x="calc(1px)" stroke-linejoin="arcs" style="stroke-width:thick;fill-rule:x"/>',
      ),
    );
    expect(out).toBe('<svg viewBox="0 0 16 16"><rect height="8"></rect></svg>');
  });

  it('keeps out of a clipPath what the Android renderer would end on', () => {
    const out = safeSvg(
      svgOf(`<clipPath id="cut"><defs/><linearGradient id="g1"/><g display="none"><rect width="1" height="1"/></g>
        <g><defs/><circle r="4"/></g></clipPath><rect width="8" height="8" clip-path="url(#cut)"/>`),
    );
    expect(out).toContain('<clipPath id="cut"><g><circle r="4"></circle></g></clipPath>');
    const misplaced = `<tspan>loose</tspan><stop/><text y="8"><rect width="1" height="1"/>T</text>`;
    expect(safeSvg(svgOf(misplaced))).toBe('<svg viewBox="0 0 16 16"><text y="8">T</text></svg>');
    const chained = `<use id="one" href="#gone"/><use href="#one"/>${DOT}`;
    expect(safeSvg(svgOf(chained))).not.toContain('<use');
  });

  it('refuses shapes that use themselves, or each other without end', () => {
    expect(safeSvg(svgOf(`<g id="loop">${DOT}<use href="#loop"/></g>`))).toBeNull();
    expect(
      safeSvg(svgOf(`<g id="one"><use href="#two"/></g><g id="two"><use href="#one"/></g>${DOT}`)),
    ).toBeNull();
    // A pattern's own shape takes the fill of the group around the pattern: here that is the pattern again.
    const pattern = '<pattern id="pat"><rect width="1" height="1"/></pattern>';
    expect(
      safeSvg(svgOf(`${pattern}<rect width="4" height="4" fill="url(#pat)"/>`)),
    ).not.toBeNull();
    expect(safeSvg(svgOf(`<g fill="url(#pat)">${pattern}<rect/></g>`))).toBeNull();
    const laughs = Array.from(
      { length: 12 },
      (_, i) => `<g id="n${i + 1}"><use href="#n${i}"/><use href="#n${i}"/></g>`,
    ).join('');
    expect(
      safeSvg(svgOf(`<defs><g id="n0">${DOT}</g>${laughs}</defs><use href="#n12"/>`)),
    ).toBeNull();
    expect(safeSvg(svgOf('<g>'.repeat(80) + DOT + '</g>'.repeat(80)))).toBeNull();
    expect(safeSvg(svgOf(DOT.repeat(3100)))).toBeNull();
  });
});

describe('sign-out', () => {
  beforeEach(() => faviconCache.clear());

  it('empties the icons held in memory', async () => {
    const load = vi.fn(async () => ({
      mediaType: 'image/svg+xml' as const,
      bytes: base64(svgOf(DOT)),
    }));
    const project = { id: 'p', hasFavicon: true, faviconAt: '2026-12-29T00:00:00.000Z' };
    expect(await faviconCache.get(project, load)).toMatchObject({ kind: 'svg' });
    await faviconCache.get(project, load);
    expect(load).toHaveBeenCalledTimes(1);
    clearForSignOut();
    await faviconCache.get(project, load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
