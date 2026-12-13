import { lookup as dnsLookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { and, eq } from 'drizzle-orm';
import type { ProjectFaviconResponse } from '../../contracts/projects.ts';
import { createLogger } from '../../lib/log/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projects } from './schema.ts';

// R5 S1 · The client's site icon. The api fetches it (the browser never calls the client's site) under strict rules:
// public addresses only, connect to the address that was checked, one redirect, magic bytes, 32 KiB, no SVG.

type MediaType = ProjectFaviconResponse['mediaType'];
export type StoredIcon = { bytes: Buffer; type: MediaType };

const log = createLogger();
const UA = 'YAN-CRM';
const REQUEST_TIMEOUT_MS = 4000;
const HTML_MAX = 256 * 1024;
export const ICON_MAX = 32 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export type HttpGet = (o: {
  address: string;
  hostname: string;
  path: string;
  maxBytes: number;
  timeoutMs: number;
}) => Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  truncated: boolean;
}>;
export type FaviconDeps = {
  /** Every address the host resolves to. */
  resolve: (hostname: string) => Promise<string[]>;
  /** One https GET to one already checked address. */
  get: HttpGet;
};

// ---------- step 2: which addresses may be contacted ----------

const V4_BLOCKED: [number, number][] = [
  [0x00000000, 8], // this network
  [0x0a000000, 8], // private
  [0x64400000, 10], // CGNAT
  [0x7f000000, 8], // loopback
  [0xa9fe0000, 16], // link-local (incl. cloud metadata)
  [0xac100000, 12], // private
  [0xc0000000, 24], // IETF protocol assignments
  [0xc0000200, 24], // documentation
  [0xc0586300, 24], // 6to4 relay
  [0xc0a80000, 16], // private
  [0xc6120000, 15], // benchmarking
  [0xc6336400, 24], // documentation
  [0xcb007100, 24], // documentation
  [0xe0000000, 4], // multicast
  [0xf0000000, 4], // reserved and broadcast
];

function v4Public(ip: string): boolean {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const n =
    ((p[0] as number) * 2 ** 24 +
      (p[1] as number) * 2 ** 16 +
      (p[2] as number) * 256 +
      (p[3] as number)) >>>
    0;
  return !V4_BLOCKED.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) >>> 0 === base;
  });
}

/** The 16 bytes of an IPv6 address, or null. Handles "::" and a dotted IPv4 tail. */
function v6Bytes(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const tail = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (tail) {
    const q = (tail[1] as string).split('.').map(Number);
    if (q.some((n) => n > 255)) return null;
    s = `${s.slice(0, tail.index)}${(((q[0] as number) << 8) | (q[1] as number)).toString(16)}:${(((q[2] as number) << 8) | (q[3] as number)).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? (halves[1] as string).split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const v = Number.parseInt(g, 16);
    out.push(v >> 8, v & 255);
  }
  return out.length === 16 ? out : null;
}

/** True only for a globally routable unicast address. Anything unparseable is refused. */
export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, ''));
  const bare = ip.replace(/^\[|\]$/g, '');
  if (kind === 4) return v4Public(bare);
  if (kind !== 6) return false;
  const b = v6Bytes(bare);
  if (!b) return false;
  const allZero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  // IPv4-mapped (::ffff:a.b.c.d) and the deprecated IPv4-compatible (::a.b.c.d): judge the embedded IPv4.
  if (allZero(0, 10) && b[10] === 0xff && b[11] === 0xff) return v4Public(b.slice(12).join('.'));
  if (allZero(0, 12)) return false; // :: , ::1 and IPv4-compatible
  // NAT64 (64:ff9b::/96) embeds an IPv4 address too.
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && allZero(4, 12)) {
    return v4Public(b.slice(12).join('.'));
  }
  const first = b[0] as number;
  const second = b[1] as number;
  if ((first & 0xfe) === 0xfc) return false; // fc00::/7 unique local
  if (first === 0xfe && (second & 0xc0) === 0x80) return false; // fe80::/10 link-local
  if (first === 0xfe && (second & 0xc0) === 0xc0) return false; // fec0::/10 site-local
  if (first === 0xff) return false; // multicast
  if (first === 0x20 && second === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return false; // documentation
  if (first === 0x20 && second === 0x02) return false; // 6to4 embeds an arbitrary IPv4
  return (first & 0xe0) === 0x20; // only 2000::/3 is global unicast today
}

const refusedName = (host: string) =>
  host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local');

// ---------- step 3: one https GET to an address that was already checked ----------

export const httpsGet: HttpGet = ({ address, hostname, path, maxBytes, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        host: address, // connect to the checked address, never to the name (no second lookup)
        port: 443,
        servername: hostname, // SNI and certificate check use the real host name
        method: 'GET',
        path,
        headers: {
          Host: hostname,
          'User-Agent': UA,
          Accept: 'text/html,image/*;q=0.8,*/*;q=0.5',
          'Accept-Encoding': 'identity',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            truncated = true;
            chunks.push(c.subarray(0, Math.max(0, c.length - (size - maxBytes))));
            res.destroy();
            return;
          }
          chunks.push(c);
        });
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
            truncated,
          });
        res.on('end', done);
        res.on('close', done);
        res.on('error', () => done());
      },
    );
    // A hard cap on the whole request: the socket timeout above only fires on an idle connection.
    const hard = setTimeout(() => req.destroy(new Error('timeout')), timeoutMs);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('close', () => clearTimeout(hard));
    req.on('error', reject);
    req.end();
  });

const defaultDeps: FaviconDeps = {
  resolve: async (hostname) => (await dnsLookup(hostname, { all: true })).map((a) => a.address),
  get: httpsGet,
};

type Budget = { deadline: number | null };
const timeLeft = (b: Budget) =>
  Math.min(REQUEST_TIMEOUT_MS, b.deadline === null ? REQUEST_TIMEOUT_MS : b.deadline - Date.now());

/** The promise's value, or null when it takes longer than `ms` (or fails). */
async function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  if (ms <= 0) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Steps 2–4 for one URL: check every address, connect to the first, follow at most one redirect. */
async function fetchUrl(
  start: URL,
  maxBytes: number,
  deps: FaviconDeps,
  budget: Budget,
): Promise<{
  url: URL;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  truncated: boolean;
} | null> {
  let url = start;
  for (let hop = 0; hop <= 1; hop++) {
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (refusedName(host) || isIP(host.replace(/^\[|\]$/g, '')) !== 0) return null;
    const addresses = await within(deps.resolve(host), timeLeft(budget));
    if (!addresses) return null;
    if (addresses.length === 0 || !addresses.every(isPublicAddress)) return null;
    const ms = timeLeft(budget);
    if (ms <= 0) return null;
    const res = await deps.get({
      address: addresses[0] as string,
      hostname: host,
      path: `${url.pathname}${url.search}`,
      maxBytes,
      timeoutMs: ms,
    });
    if (REDIRECTS.has(res.status)) {
      const loc = res.headers.location;
      if (hop === 1 || typeof loc !== 'string') return null; // a second redirect stops the fetch
      try {
        url = new URL(loc, url);
      } catch {
        return null;
      }
      continue;
    }
    return { url, ...res };
  }
  return null;
}

// ---------- step 5: find the icon ----------

/** The first `<link rel~="icon" href>` of an HTML page, resolved against the page's final URL. */
export function iconHref(html: string, base: URL): URL | null {
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (name: string) =>
      new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
    const rel = attr('rel');
    const href = attr('href');
    const relValue = rel?.[1] ?? rel?.[2] ?? rel?.[3] ?? '';
    const hrefValue = (href?.[1] ?? href?.[2] ?? href?.[3] ?? '').trim();
    if (!relValue.toLowerCase().includes('icon') || !hrefValue) continue;
    try {
      return new URL(hrefValue, base);
    } catch {}
  }
  return null;
}

// ---------- step 6: keep only a real small image ----------

// R5 follow-up (owner decision, 2026-12-13): a site whose only icon is an SVG may keep it, but only when the file is
// plain vector art. Anything that can run or fetch (script, event handlers, foreignObject, external references,
// entities, animation of links) is refused, and the icon route serves the file sandboxed.
const SVG_FORBIDDEN_TAGS =
  /<\s*(script|foreignobject|iframe|embed|object|link|meta|a|animate|animatemotion|animatetransform|set|handler|listener|audio|video|canvas|body|html|style\b[^>]*@import)\b/i;

/** True for a small, self-contained SVG: no script, no event handler, no external reference, no entity. */
export function isSafeSvg(buf: Buffer): boolean {
  if (buf.length === 0 || buf.length > ICON_MAX || buf.includes(0)) return false;
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  // Only an XML declaration or comments may come before the root <svg>.
  if (!/^\s*(?:<\?xml[^>]*\?>\s*|<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return false;
  if (/<!doctype|<!entity|<!\[cdata\[(?=[\s\S]*<script)/i.test(text)) return false;
  if (SVG_FORBIDDEN_TAGS.test(text)) return false;
  if (/\bon[a-z]+\s*=/i.test(text)) return false;
  if (/javascript:|vbscript:|@import|expression\s*\(/i.test(text)) return false;
  // url(...) may only point at an id inside the file.
  for (const m of text.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
    if (!(m[2] ?? '').trim().startsWith('#')) return false;
  }
  // href / xlink:href may only be an id inside the file or an inline raster image.
  for (const m of text.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const v = (m[1] ?? m[2] ?? '').trim();
    if (
      !(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*$/i.test(v))
    ) {
      return false;
    }
  }
  return !/&#?\w+;/.test(text.replace(/&(amp|lt|gt|quot|apos);/g, ''));
}

/** The type the bytes really are (magic bytes), or null. HTML and everything else are discarded; SVG is judged by `isSafeSvg`. */
export function sniffImage(buf: Buffer): MediaType | null {
  if (buf.length === 0 || buf.length > ICON_MAX) return null;
  const starts = (...bytes: number[]) => bytes.every((b, i) => buf[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (
    buf.subarray(0, 6).toString('latin1') === 'GIF87a' ||
    buf.subarray(0, 6).toString('latin1') === 'GIF89a'
  ) {
    return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (starts(0x00, 0x00, 0x01, 0x00) && buf.length >= 6 && buf.readUInt16LE(4) > 0)
    return 'image/x-icon';
  return null;
}

async function fetchImage(url: URL, deps: FaviconDeps, budget: Budget): Promise<StoredIcon | null> {
  const res = await fetchUrl(url, ICON_MAX + 1, deps, budget);
  if (!res || res.status !== 200 || res.truncated) return null;
  const declared = String(res.headers['content-type'] ?? '').toLowerCase();
  if (declared.includes('html')) return null;
  const type = sniffImage(res.body);
  if (type) return { bytes: res.body, type };
  return isSafeSvg(res.body) ? { bytes: res.body, type: 'image/svg+xml' } : null;
}

/**
 * The icon of `https://host` (rules 1–6), or null. Never throws: any failure is "no icon". `budgetMs` caps the whole
 * run (the settings save waits at most that long); without it each request has its own 4 seconds.
 */
export async function fetchFavicon(
  origin: string,
  o: { deps?: Partial<FaviconDeps>; budgetMs?: number } = {},
): Promise<StoredIcon | null> {
  const deps = { ...defaultDeps, ...o.deps };
  const budget: Budget = { deadline: o.budgetMs ? Date.now() + o.budgetMs : null };
  const run = async (): Promise<StoredIcon | null> => {
    const home = new URL(`${origin}/`);
    const page = await fetchUrl(home, HTML_MAX, deps, budget).catch(() => null);
    if (page && page.status === 200) {
      const link = iconHref(page.body.toString('utf8'), page.url);
      if (link) {
        const icon = await fetchImage(link, deps, budget).catch(() => null);
        if (icon) return icon;
      }
    }
    return await fetchImage(new URL('/favicon.ico', home), deps, budget);
  };
  // The settings save waits at most `budgetMs` in total, whatever the network does.
  return (o.budgetMs ? within(run(), o.budgetMs) : run().catch(() => null)).catch(() => null);
}

// ---------- storing ----------

/** Fetches and stores the icon for a client already holding `website` (used by Create, in the background). */
export async function storeFavicon(
  projectId: string,
  origin: string,
  deps?: Partial<FaviconDeps>,
): Promise<boolean> {
  const icon = await fetchFavicon(origin, { deps });
  if (!icon) {
    log.warn('project favicon not stored', { route: 'POST /projects', reason: 'no_icon' });
    return false;
  }
  await withSystem(projectId, (tx) =>
    tx
      .update(projects)
      .set({ favicon: icon.bytes, faviconType: icon.type, faviconAt: new Date() })
      // Only while the client still has this site: a later change must not be overwritten by a slow fetch.
      .where(and(eq(projects.id, projectId), eq(projects.website, origin))),
  );
  return true;
}

const pending = new Set<Promise<void>>();

/** Create does not wait for the icon: start it, report a failure as a warning only. */
export function storeFaviconInBackground(
  projectId: string,
  origin: string,
  deps?: Partial<FaviconDeps>,
): void {
  const p: Promise<void> = storeFavicon(projectId, origin, deps)
    .then(() => {})
    .catch(() => {
      log.warn('project favicon not stored', { route: 'POST /projects', reason: 'store_failed' });
    })
    .finally(() => pending.delete(p));
  pending.add(p);
}

/** Tests only: wait for every background icon fetch to settle. */
export const settleFavicons = async () => {
  await Promise.all([...pending]);
};
