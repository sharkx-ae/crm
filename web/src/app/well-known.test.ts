import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../proxy.ts';

// Only the matcher of the proxy is read; its locale middleware does not load under the test runner.
vi.mock('next-intl/middleware', () => ({ default: () => () => null }));

// M20 S1. The files live in a dot folder, which the test runner does not search, so their test sits here.
const FINGERPRINT = Array.from({ length: 32 }, () => 'AB').join(':');
const SECOND = Array.from({ length: 32 }, () => '0f').join(':');

/** Each case loads the routes and the env reader afresh: the web reads its environment once. */
async function load(env: Record<string, string>) {
  vi.resetModules();
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('MOBILE_IOS_TEAM_ID', '');
  vi.stubEnv('MOBILE_ANDROID_CERT_SHA256', '');
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return {
    android: (await import('./.well-known/assetlinks.json/route.ts')).GET,
    apple: (await import('./.well-known/apple-app-site-association/route.ts')).GET,
  };
}
afterEach(() => vi.unstubAllEnvs());

describe('/.well-known (M20 S1)', () => {
  it('names our package with every fingerprint, as JSON with no redirect', async () => {
    const { android } = await load({
      MOBILE_ANDROID_CERT_SHA256: `${FINGERPRINT}, ${SECOND}`,
    });
    const res = android();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('location')).toBeNull();
    expect(await res.json()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'ae.sharkx.yancrm',
          sha256_cert_fingerprints: [FINGERPRINT, SECOND.toUpperCase()],
        },
      },
    ]);
  });

  it('gives iPhone exactly the five return paths, and no other', async () => {
    const { apple } = await load({ MOBILE_IOS_TEAM_ID: 'ABCDE12345' });
    const res = apple();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    const app = 'ABCDE12345.ae.sharkx.yancrm';
    expect(await res.json()).toEqual({
      applinks: {
        details: [
          {
            appIDs: [app],
            components: ['meta', 'google', 'tiktok', 'linkedin', 'snapchat'].map((p) => ({
              '/': `/api/oauth/${p}/app`,
            })),
          },
        ],
      },
      webcredentials: { apps: [app] },
    });
  });

  it('is 404 without the values', async () => {
    const { android, apple } = await load({});
    expect(android().status).toBe(404);
    expect(apple().status).toBe(404);
  });

  it.each([
    ['MOBILE_ANDROID_CERT_SHA256', 'AB:CD'],
    ['MOBILE_ANDROID_CERT_SHA256', `${FINGERPRINT},nonsense`],
    ['MOBILE_ANDROID_CERT_SHA256', ' , '],
    ['MOBILE_IOS_TEAM_ID', 'abcde12345'],
    ['MOBILE_IOS_TEAM_ID', 'ABCDE1234'],
    ['MOBILE_IOS_TEAM_ID', 'ABCDE12345"}'],
  ])('is 404 for a malformed %s (%s)', async (name, value) => {
    const { android, apple } = await load({ [name]: value });
    expect((name === 'MOBILE_IOS_TEAM_ID' ? apple : android)().status).toBe(404);
  });

  it('needs no sign-in: the proxy does not run for these addresses, and still runs for a page', () => {
    const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
    expect(matches('/.well-known/assetlinks.json')).toBe(false);
    expect(matches('/.well-known/apple-app-site-association')).toBe(false);
    expect(matches('/clients')).toBe(true);
  });
});
