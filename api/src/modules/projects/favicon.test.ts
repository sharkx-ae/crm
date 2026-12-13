import { describe, expect, it } from 'vitest';
import {
  type FaviconDeps,
  fetchFavicon,
  type HttpGet,
  iconHref,
  isPublicAddress,
  isSafeSvg,
  sniffImage,
} from './favicon.ts';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(40, 1),
]);
const ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0]);
const PUBLIC = '93.184.216.34';

type Reply = { status?: number; headers?: Record<string, string>; body?: Buffer | string };
/** A fake network: a table of host → addresses and `host/path` → reply. Records every connection. */
function net(dns: Record<string, string[]>, pages: Record<string, Reply>) {
  const connections: { address: string; hostname: string; path: string }[] = [];
  const get: HttpGet = async ({ address, hostname, path }) => {
    connections.push({ address, hostname, path });
    const r = pages[`${hostname}${path}`];
    if (!r) return { status: 404, headers: {}, body: Buffer.alloc(0), truncated: false };
    const body = Buffer.isBuffer(r.body) ? r.body : Buffer.from(r.body ?? '');
    return { status: r.status ?? 200, headers: r.headers ?? {}, body, truncated: false };
  };
  const deps: FaviconDeps = {
    resolve: async (h) => {
      const a = dns[h];
      if (!a) throw new Error('ENOTFOUND');
      return a;
    },
    get,
  };
  return { deps, connections };
}

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '100.127.255.255',
    '0.0.0.0',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '198.18.0.1',
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254',
    '64:ff9b::a00:1',
    '2001:db8::1',
    'not-an-ip',
  ])('refuses %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each([
    '93.184.216.34',
    '8.8.8.8',
    '172.32.0.1',
    '100.128.0.1',
    '2606:2800:220:1:248:1893:25c8:1946',
    '::ffff:8.8.8.8',
  ])('allows %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });
});

describe('sniffImage', () => {
  it('knows the five types by their magic bytes', () => {
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(sniffImage(Buffer.from('GIF89a....'))).toBe('image/gif');
    expect(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(ICO)).toBe('image/x-icon');
  });

  it('discards SVG (judged separately), HTML, empty and anything over 32 KiB', () => {
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImage(Buffer.from('<!doctype html><html></html>'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
    expect(sniffImage(Buffer.concat([PNG, Buffer.alloc(32 * 1024)]))).toBeNull();
  });
});

describe('isSafeSvg', () => {
  const wrap = (inner: string) =>
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`);
  it('accepts plain vector art, inner references and inline raster images', () => {
    expect(
      isSafeSvg(
        wrap('<defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="4" height="4"/>'),
      ),
    ).toBe(true);
    expect(isSafeSvg(wrap('<use href="#g"/>'))).toBe(true);
    expect(isSafeSvg(wrap('<image href="data:image/png;base64,iVBORw0KGgo="/>'))).toBe(true);
    expect(isSafeSvg(Buffer.from('<!-- c --><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(
      true,
    );
  });

  it.each([
    ['a script', '<script>alert(1)</script>'],
    ['an event handler', '<rect onload="x()" width="1" height="1"/>'],
    ['foreignObject', '<foreignObject><div/></foreignObject>'],
    ['an external image', '<image href="https://evil.test/x.png"/>'],
    ['an external use', '<use xlink:href="https://evil.test/a.svg#x"/>'],
    ['a javascript link', '<a href="javascript:alert(1)"><rect/></a>'],
    ['an external url()', '<rect fill="url(https://evil.test/p)"/>'],
    ['an import', '<style>@import "https://evil.test/a.css";</style>'],
    ['an animate that rewrites a link', '<a><animate attributeName="href" to="javascript:x"/></a>'],
    ['an entity', '<text>&xxe;</text>'],
    ['an iframe', '<iframe src="https://evil.test"/>'],
  ])('rejects %s', (_n, inner) => {
    expect(isSafeSvg(wrap(inner))).toBe(false);
  });

  it('rejects a doctype with entities, HTML, an oversize file and a non-SVG root', () => {
    expect(
      isSafeSvg(
        Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>'),
      ),
    ).toBe(false);
    expect(isSafeSvg(Buffer.from('<html><svg/></html>'))).toBe(false);
    expect(isSafeSvg(Buffer.concat([wrap('<rect/>'), Buffer.alloc(33 * 1024, 32)]))).toBe(false);
    expect(isSafeSvg(Buffer.from('<div>hi</div>'))).toBe(false);
  });
});

describe('iconHref', () => {
  const base = new URL('https://client.ae/en/');
  it('takes the first rel~=icon link and resolves it against the page', () => {
    const html = `<link rel="stylesheet" href="/a.css"><link rel='shortcut icon' href='/img/f.png'><link rel="icon" href="/x.png">`;
    expect(iconHref(html, base)?.href).toBe('https://client.ae/img/f.png');
  });
  it('is null when there is no icon link', () => {
    expect(iconHref('<link rel="stylesheet" href="/a.css">', base)).toBeNull();
  });
});

describe('fetchFavicon', () => {
  it('reads the linked icon from the page and connects to the address it checked', async () => {
    const { deps, connections } = net(
      { 'client.ae': [PUBLIC] },
      {
        'client.ae/': { body: '<html><link rel="icon" href="/logo.png"></html>' },
        'client.ae/logo.png': { body: PNG, headers: { 'content-type': 'image/png' } },
      },
    );
    const icon = await fetchFavicon('https://client.ae', { deps });
    expect(icon?.type).toBe('image/png');
    expect(icon?.bytes.equals(PNG)).toBe(true);
    expect(connections.map((c) => c.address)).toEqual([PUBLIC, PUBLIC]);
    expect(connections.every((c) => c.hostname === 'client.ae')).toBe(true);
  });

  it('falls back to /favicon.ico once when the page has no usable link', async () => {
    const { deps, connections } = net(
      { 'client.ae': [PUBLIC] },
      { 'client.ae/': { body: '<html></html>' }, 'client.ae/favicon.ico': { body: ICO } },
    );
    const icon = await fetchFavicon('https://client.ae', { deps });
    expect(icon?.type).toBe('image/x-icon');
    expect(connections.map((c) => c.path)).toEqual(['/', '/favicon.ico']);
  });

  it('keeps a plain SVG icon, with the type image/svg+xml', async () => {
    const svg =
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z" fill="#000"/></svg>';
    const { deps } = net(
      { 'client.ae': [PUBLIC] },
      {
        'client.ae/': { body: '<link rel="icon" href="/a.svg">' },
        'client.ae/a.svg': { body: svg, headers: { 'content-type': 'image/svg+xml' } },
      },
    );
    const icon = await fetchFavicon('https://client.ae', { deps });
    expect(icon?.type).toBe('image/svg+xml');
    expect(icon?.bytes.toString()).toBe(svg);
  });

  it('drops an unsafe SVG and an HTML page that calls itself an icon', async () => {
    const bad = net(
      { 'client.ae': [PUBLIC] },
      {
        'client.ae/': { body: '<link rel="icon" href="/a.svg">' },
        'client.ae/a.svg': {
          body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        },
        'client.ae/favicon.ico': { body: '<html>not an icon</html>' },
      },
    );
    expect(await fetchFavicon('https://client.ae', { deps: bad.deps })).toBeNull();
  });

  it.each(['10.0.0.5', '169.254.169.254', '127.0.0.1', '::1'])(
    'opens no connection when the host resolves to %s',
    async (addr) => {
      const { deps, connections } = net({ 'client.ae': [addr] }, {});
      expect(await fetchFavicon('https://client.ae', { deps })).toBeNull();
      expect(connections).toEqual([]);
    },
  );

  it('refuses a host when any one of its addresses is private', async () => {
    const { deps, connections } = net({ 'client.ae': [PUBLIC, '10.0.0.5'] }, {});
    expect(await fetchFavicon('https://client.ae', { deps })).toBeNull();
    expect(connections).toEqual([]);
  });

  it('refuses *.localhost and *.local without resolving them', async () => {
    const { deps, connections } = net({}, {});
    expect(await fetchFavicon('https://app.localhost', { deps })).toBeNull();
    expect(await fetchFavicon('https://printer.local', { deps })).toBeNull();
    expect(connections).toEqual([]);
  });

  it('follows one redirect, and stops when it points at a private address', async () => {
    const ok = net(
      { 'client.ae': [PUBLIC], 'www.client.ae': [PUBLIC] },
      {
        'client.ae/': { status: 301, headers: { location: 'https://www.client.ae/' } },
        'www.client.ae/': { body: '<link rel="icon" href="/i.png">' },
        'www.client.ae/i.png': { body: PNG },
      },
    );
    expect((await fetchFavicon('https://client.ae', { deps: ok.deps }))?.type).toBe('image/png');

    const bad = net(
      { 'client.ae': [PUBLIC], 'internal.client.ae': ['10.0.0.9'] },
      {
        'client.ae/': { status: 302, headers: { location: 'https://internal.client.ae/' } },
        'client.ae/favicon.ico': {
          status: 302,
          headers: { location: 'https://internal.client.ae/' },
        },
      },
    );
    expect(await fetchFavicon('https://client.ae', { deps: bad.deps })).toBeNull();
    expect(bad.connections.every((c) => c.address === PUBLIC)).toBe(true);
  });

  it('does not follow a redirect to http or a second redirect', async () => {
    const http = net(
      { 'client.ae': [PUBLIC] },
      { 'client.ae/': { status: 301, headers: { location: 'http://client.ae/' } } },
    );
    expect(await fetchFavicon('https://client.ae', { deps: http.deps })).toBeNull();

    const twice = net(
      { 'client.ae': [PUBLIC], 'a.client.ae': [PUBLIC], 'b.client.ae': [PUBLIC] },
      {
        'client.ae/': { status: 301, headers: { location: 'https://a.client.ae/' } },
        'a.client.ae/': { status: 301, headers: { location: 'https://b.client.ae/' } },
        'b.client.ae/': { body: '<link rel="icon" href="/i.png">' },
        'b.client.ae/i.png': { body: PNG },
      },
    );
    expect(await fetchFavicon('https://client.ae', { deps: twice.deps })).toBeNull();
    expect(twice.connections.some((c) => c.hostname === 'b.client.ae')).toBe(false);
  });

  it('gives up inside the budget when the lookup never answers', async () => {
    const deps: FaviconDeps = {
      resolve: () => new Promise(() => {}),
      get: async () => {
        throw new Error('x');
      },
    };
    const t0 = Date.now();
    expect(await fetchFavicon('https://client.ae', { deps, budgetMs: 150 })).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('is null, never an error, when the network fails', async () => {
    const deps: FaviconDeps = {
      resolve: async () => [PUBLIC],
      get: async () => {
        throw new Error('ECONNRESET');
      },
    };
    expect(await fetchFavicon('https://client.ae', { deps })).toBeNull();
  });
});
