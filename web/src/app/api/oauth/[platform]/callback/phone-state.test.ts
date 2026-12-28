import { NextRequest } from 'next/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiCall } from '../../../../../lib/api/client.ts';
import { GET } from './route.ts';

vi.mock('../../../../../lib/api/client.ts', () => ({ apiCall: vi.fn() }));
const jar = { value: undefined as string | undefined, deleted: false };
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (jar.value ? { value: jar.value } : undefined),
    delete: () => {
      jar.deleted = true;
    },
  }),
}));

const PROJECT = '11111111-1111-4111-8111-111111111111';
const ctx = (platform: string) => ({ params: Promise.resolve({ platform }) });
const where = (res: Response) => new URL(res.headers.get('location') as string);

beforeAll(() => {
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('API_URL', 'http://localhost:4000');
  vi.stubEnv('INTERNAL_API_TOKEN', 'x'.repeat(32));
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('NODE_ENV', 'test');
});
beforeEach(() => {
  jar.value = undefined;
  jar.deleted = false;
  vi.mocked(apiCall).mockReset();
});

// M16 S2, M20 S2: a sign-in started in the phone app carries a marked state and goes on to the app's verified link.
describe('a state of the phone app', () => {
  const state = (claim: object) =>
    `${Buffer.from(JSON.stringify(claim)).toString('base64url')}.sig`;
  const phone = (platform: string) => state({ p: PROJECT, u: 'u', k: platform, e: 1, c: 'm' });
  const returnTo = (platform: string, query: string) =>
    GET(
      new NextRequest(`http://localhost:3000/api/oauth/${platform}/callback?${query}`),
      ctx(platform),
    );

  it.each(['meta', 'google', 'tiktok', 'linkedin', 'snapchat'])(
    '%s: lands on the fixed app address with code and state, calling nothing and leaving the cookie',
    async (platform) => {
      jar.value = 'a.web-sign-in';
      const s = phone(platform);
      const codeName = platform === 'tiktok' ? 'auth_code' : 'code';
      const res = await returnTo(
        platform,
        `${codeName}=C&state=${s}&next=https://evil.example&redirect_uri=x`,
      );
      const to = where(res);
      expect(to.origin).toBe('http://localhost:3000');
      expect(to.pathname).toBe(`/api/oauth/${platform}/app`);
      expect([...to.searchParams]).toEqual([
        ['code', 'C'],
        ['state', s],
      ]);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(apiCall).not.toHaveBeenCalled();
      expect(jar.deleted).toBe(false);
    },
  );

  it('passes a cancelled sign-in on with its error', async () => {
    const s = phone('meta');
    const to = where(await returnTo('meta', `error=access_denied&state=${s}`));
    expect([...to.searchParams]).toEqual([
      ['state', s],
      ['error', 'access_denied'],
    ]);
  });

  it.each([
    ['another platform’s state', () => phone('google')],
    ['no mark', () => state({ p: PROJECT, u: 'u', k: 'meta', e: 1 })],
    ['another mark', () => state({ p: PROJECT, u: 'u', k: 'meta', e: 1, c: 'web' })],
    ['no project', () => state({ k: 'meta', c: 'm' })],
    ['no signature', () => phone('meta').replace('.sig', '')],
    ['not JSON', () => `${Buffer.from('nonsense').toString('base64url')}.sig`],
    ['too long', () => `${phone('meta')}${'x'.repeat(2048)}`],
  ])('never reaches the app address with %s', async (_why, make) => {
    const res = await returnTo('meta', `code=C&state=${make()}`);
    expect(where(res).pathname).not.toContain('/app');
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('never reaches the app address for an unknown platform', async () => {
    const res = await returnTo('youtube', `code=C&state=${phone('youtube')}`);
    expect(where(res).pathname).toBe('/clients');
  });
});
