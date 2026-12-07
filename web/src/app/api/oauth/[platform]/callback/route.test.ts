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
const back = (query: string) =>
  new NextRequest(`http://localhost:3000/api/oauth/meta/callback?${query}`);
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

describe('oauth callback route', () => {
  it('completes only for the browser that started the sign-in (same state in its cookie)', async () => {
    jar.value = 'signed.state';
    vi.mocked(apiCall).mockResolvedValue({ projectId: PROJECT, connected: true, reason: null });
    const res = await GET(back('code=C&state=signed.state'), ctx('meta'));
    expect(where(res).pathname).toBe(`/p/${PROJECT}/integrations`);
    expect(where(res).search).toBe('?connected=meta');
    expect(apiCall).toHaveBeenCalledTimes(1);
    expect(jar.deleted).toBe(true); // one use
  });

  it('refuses a return with no cookie or another state, without calling the api', async () => {
    const none = await GET(back('code=C&state=signed.state'), ctx('meta'));
    expect(where(none).search).toBe('?error=denied');
    jar.value = 'someone.elses.state';
    const other = await GET(back('code=C&state=signed.state'), ctx('meta'));
    expect(where(other).search).toBe('?error=denied');
    expect(apiCall).not.toHaveBeenCalled();
  });

  // L6: a return that is not the sign-in this browser last started is "expired", and never throws the person to a blank page.
  const stateFor = (projectId: string) =>
    `${Buffer.from(JSON.stringify({ p: projectId, u: 'u', k: 'meta', e: 1 })).toString('base64url')}.sig`;

  it('says the sign-in expired, on the client’s own page, when the state names one', async () => {
    const state = stateFor(PROJECT);
    const none = await GET(back(`code=C&state=${state}`), ctx('meta'));
    expect(where(none).pathname).toBe(`/p/${PROJECT}/integrations`);
    expect(where(none).search).toBe('?error=signin_expired');
    // A newer sign-in in another tab: its cookie stays, so that tab can still finish.
    jar.value = stateFor('22222222-2222-4222-8222-222222222222');
    const other = await GET(back(`code=C&state=${state}`), ctx('meta'));
    expect(where(other).search).toBe('?error=signin_expired');
    expect(jar.deleted).toBe(false);
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('never lands anywhere but its own origin, whatever the state claims', async () => {
    const evil = `${Buffer.from(JSON.stringify({ p: '../../evil', e: 1 })).toString('base64url')}.sig`;
    const res = await GET(back(`code=C&state=${evil}`), ctx('meta'));
    expect(where(res).origin).toBe('http://localhost:3000');
    expect(where(res).pathname).toBe('/clients');
    expect(where(res).search).toBe('?error=denied');
  });

  it('carries the api reason back as ?error= and never leaves the app origin', async () => {
    jar.value = 's.s';
    vi.mocked(apiCall).mockResolvedValue({
      projectId: PROJECT,
      connected: false,
      reason: 'page_role_missing',
    });
    const res = await GET(back('code=C&state=s.s'), ctx('meta'));
    expect(where(res).origin).toBe('http://localhost:3000');
    expect(where(res).search).toBe('?error=page_role_missing');
  });

  it('TikTok sends auth_code: the api gets it as code', async () => {
    jar.value = 'signed.state';
    vi.mocked(apiCall).mockResolvedValue({ projectId: PROJECT, connected: true, reason: null });
    const res = await GET(
      new NextRequest(
        'http://localhost:3000/api/oauth/tiktok/callback?auth_code=AC&state=signed.state',
      ),
      ctx('tiktok'),
    );
    expect(where(res).search).toBe('?connected=tiktok');
    expect(apiCall).toHaveBeenCalledWith(
      expect.anything(),
      '/oauth/tiktok/complete',
      expect.objectContaining({ body: { state: 'signed.state', code: 'AC' } }),
    );
    expect(jar.deleted).toBe(true);
  });

  it('a code wins over an auth_code, and a TikTok return with neither is passed on without one', async () => {
    jar.value = 's.s';
    vi.mocked(apiCall).mockResolvedValue({
      projectId: PROJECT,
      connected: false,
      reason: 'denied',
    });
    await GET(
      new NextRequest(
        'http://localhost:3000/api/oauth/tiktok/callback?code=C&auth_code=AC&state=s.s',
      ),
      ctx('tiktok'),
    );
    expect(vi.mocked(apiCall).mock.calls[0]?.[2]).toMatchObject({ body: { code: 'C' } });
    vi.mocked(apiCall).mockClear();
    await GET(
      new NextRequest(
        'http://localhost:3000/api/oauth/tiktok/callback?error=access_denied&state=s.s',
      ),
      ctx('tiktok'),
    );
    expect(vi.mocked(apiCall).mock.calls[0]?.[2]).toMatchObject({
      body: { state: 's.s', error: 'access_denied' },
    });
  });

  it('a TikTok return carrying another browser cookie is refused without calling the api', async () => {
    jar.value = 'someone.elses.state';
    const res = await GET(
      new NextRequest(
        'http://localhost:3000/api/oauth/tiktok/callback?auth_code=AC&state=signed.state',
      ),
      ctx('tiktok'),
    );
    expect(where(res).search).toBe('?error=denied');
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('an unknown platform or an api failure lands on a plain denied', async () => {
    expect(where(await GET(back('state=x'), ctx('youtube'))).search).toBe('?error=denied');
    jar.value = 's.s';
    vi.mocked(apiCall).mockRejectedValue(new Error('down'));
    expect(where(await GET(back('code=C&state=s.s'), ctx('meta'))).search).toBe('?error=denied');
  });
});

describe.each(['linkedin', 'snapchat'])('%s return (F9b)', (platform) => {
  const returnTo = (query: string) =>
    new NextRequest(`http://localhost:3000/api/oauth/${platform}/callback?${query}`);

  it('forwards code and state to the api for the browser that started it, and lands on the connected card', async () => {
    jar.value = 'signed.state';
    vi.mocked(apiCall).mockResolvedValue({ projectId: PROJECT, connected: true, reason: null });
    const res = await GET(returnTo('code=C&state=signed.state'), ctx(platform));
    expect(where(res).pathname).toBe(`/p/${PROJECT}/integrations`);
    expect(where(res).search).toBe(`?connected=${platform}`);
    expect(apiCall).toHaveBeenCalledWith(
      expect.anything(),
      `/oauth/${platform}/complete`,
      expect.objectContaining({ body: { state: 'signed.state', code: 'C' } }),
    );
    expect(jar.deleted).toBe(true);
  });

  it('refuses a return carrying another browser’s cookie, without calling the api', async () => {
    jar.value = 'someone.elses.state';
    const res = await GET(returnTo('code=C&state=signed.state'), ctx(platform));
    expect(where(res).search).toBe('?error=denied');
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('carries the platform’s own reason back as ?error= and passes a cancelled sign-in on as such', async () => {
    jar.value = 's.s';
    vi.mocked(apiCall).mockResolvedValue({
      projectId: PROJECT,
      connected: false,
      reason: `${platform === 'linkedin' ? 'linkedin_account_missing' : 'snapchat_org_admin_missing'}`,
    });
    const res = await GET(returnTo('code=C&state=s.s'), ctx(platform));
    expect(where(res).origin).toBe('http://localhost:3000');
    expect(where(res).search).toMatch(
      /^\?error=(linkedin_account_missing|snapchat_org_admin_missing)$/,
    );
    vi.mocked(apiCall).mockClear();
    await GET(returnTo('error=access_denied&state=s.s'), ctx(platform));
    expect(vi.mocked(apiCall).mock.calls[0]?.[2]).toMatchObject({
      body: { state: 's.s', error: 'access_denied' },
    });
  });
});
