import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import ar from '../../../../../../messages/ar/common.json';
import en from '../../../../../../messages/en/common.json';
import fr from '../../../../../../messages/fr/common.json';
import { apiCall } from '../../../../../lib/api/client.ts';
import { GET } from './route.ts';

vi.mock('../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));

const ctx = (platform: string) => ({ params: Promise.resolve({ platform }) });
const open = (platform: string, query = 'code=SECRET-CODE&state=SECRET-STATE') =>
  GET(new Request(`http://localhost:3000/api/oauth/${platform}/app?${query}`), ctx(platform));
const inside = (html: string, tag: string) =>
  [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1] as string);
const hashOf = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

describe.each(['meta', 'google', 'tiktok', 'linkedin', 'snapchat'])(
  'the fallback page of %s',
  (platform) => {
    it('says it in three languages, holds nothing from the address and calls nothing', async () => {
      const res = await open(platform, 'code=SECRET-CODE&state=SECRET-STATE&error=<img%20src=x>');
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      const html = await res.text();
      for (const words of [en, ar, fr]) expect(html).toContain(words.oauthApp.body);
      expect(html).toContain('dir="rtl"');
      expect(html).not.toContain('SECRET');
      expect(html).not.toContain('<img');
      expect(html).not.toContain('yancrm:');
      expect(apiCall).not.toHaveBeenCalled();
    });
  },
);

describe('what protects the fallback page', () => {
  it('is not stored, sends no referrer and allows its own script and style alone', async () => {
    const res = await open('meta');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    const html = await res.text();
    const [script] = inside(html, 'script') as [string];
    const [style] = inside(html, 'style') as [string];
    const csp = res.headers.get('content-security-policy') as string;
    expect(csp.split('; ')).toEqual([
      "default-src 'none'",
      `script-src ${hashOf(script)}`,
      `style-src ${hashOf(style)}`,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ]);
    // One script, and all it does is take the query out of the address bar.
    expect(inside(html, 'script')).toEqual(["history.replaceState(null,'',location.pathname);"]);
    // Nothing is loaded from anywhere, and the page reads without the script.
    expect(html).not.toMatch(/https?:\/\/|<link|<iframe| src=|style="/);
    expect(html).toContain('<a href="/">');
  });

  it('is 404 for a platform we do not know', async () => {
    const res = await open('youtube');
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});
