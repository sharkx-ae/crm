import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  authUrl,
  downloadLeads,
  exchangeAuthCode,
  formFields,
  getLead,
  isTransient,
  listAdvertisers,
  listForms,
  PATHS,
  setTiktokFetch,
  subscribeLeads,
  TiktokError,
  type TiktokErrorKind,
} from './api.ts';

// F9a T3: the TikTok client on docs-shape fixtures (tests/fixtures/tiktok). No network.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../tests/fixtures/tiktok', `${name}.json`),
      'utf8',
    ),
  ) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const app = { appId: '7000000000000', appSecret: 'app-secret-for-tests' };
const TOKEN = 'TTFIXTUREaccess0123456789';
const noSleep = async () => undefined;

type Seen = {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: string | null;
};
/** Answers by path (under the v1.3 base); records each call. */
function stub(answers: Record<string, () => Response>) {
  const seen: Seen[] = [];
  setTiktokFetch(async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace('/open_api/v1.3/', '');
    seen.push({
      method: init.method ?? 'GET',
      path,
      query: u.searchParams,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? init.body : null,
    });
    const hit = answers[path];
    return hit ? hit() : json(404, {});
  });
  return seen;
}
afterEach(() => setTiktokFetch(undefined));

const kindOf = async (
  p: Promise<unknown>,
): Promise<{ kind: TiktokErrorKind; code: number | null }> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof TiktokError)) throw new Error('expected a TiktokError');
  return { kind: err.kind, code: err.code };
};

describe('sign in', () => {
  it('builds the portal url with app id, state and redirect uri, and no secret', () => {
    const u = new URL(authUrl(app, 'http://localhost:3000/api/oauth/tiktok/callback', 'STATE'));
    expect(u.origin + u.pathname).toBe('https://business-api.tiktok.com/portal/auth');
    expect(u.searchParams.get('app_id')).toBe(app.appId);
    expect(u.searchParams.get('state')).toBe('STATE');
    expect(u.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/oauth/tiktok/callback',
    );
    expect(u.toString()).not.toContain(app.appSecret);
  });

  it('exchanges the auth code: token, advertisers, and the secret travels in a POST body only', async () => {
    const seen = stub({ [PATHS.token]: () => json(200, fixture('oauth-token')) });
    const grant = await exchangeAuthCode(app, 'AUTHCODE');
    expect(grant).toEqual({
      accessToken: TOKEN,
      advertiserIds: ['7100000000000000001', '7100000000000000002'],
      expiresAt: null,
    });
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.query.toString()).toBe('');
    expect(JSON.parse(seen[0]?.body ?? '{}')).toEqual({
      app_id: app.appId,
      secret: app.appSecret,
      auth_code: 'AUTHCODE',
    });
  });

  it('keeps a lifetime when TikTok sends one (⚑1), else no expiry', async () => {
    const body = fixture<{ data: Record<string, unknown> }>('oauth-token');
    body.data.expires_in = 86_400;
    stub({ [PATHS.token]: () => json(200, body) });
    const now = new Date('2026-12-02T00:00:00Z');
    expect((await exchangeAuthCode(app, 'C', now)).expiresAt).toEqual(
      new Date('2026-12-03T00:00:00Z'),
    );
  });

  it('a grant with no advertiser is returned as it is (the connect decides what that means)', async () => {
    stub({ [PATHS.token]: () => json(200, fixture('oauth-token-no-advertiser')) });
    expect((await exchangeAuthCode(app, 'C')).advertiserIds).toEqual([]);
  });
});

describe('advertisers, forms, fields, subscription', () => {
  it('lists advertisers with names; the token goes in a header, never the url', async () => {
    const seen = stub({ [PATHS.advertisers]: () => json(200, fixture('advertisers')) });
    expect(await listAdvertisers(app, TOKEN)).toEqual([
      { id: '7100000000000000001', name: 'Lumiere Aesthetics' },
      { id: '7100000000000000002', name: 'Lumiere Studio' },
    ]);
    expect(seen[0]?.headers['Access-Token']).toBe(TOKEN);
    expect(seen[0]?.query.toString()).not.toContain(TOKEN);
  });

  it('lists lead forms of one advertiser (lead generation only)', async () => {
    const seen = stub({ [PATHS.forms]: () => json(200, fixture('pages')) });
    expect(await listForms(TOKEN, '7100000000000000001')).toEqual([
      { id: '7200000000000000001', name: 'Botox enquiry' },
      { id: '7200000000000000002', name: 'Fillers enquiry' },
    ]);
    expect(seen[0]?.query.get('advertiser_id')).toBe('7100000000000000001');
    expect(seen[0]?.query.get('business_type')).toBe('LEAD_GEN');
  });

  it('reads the questions of a form with their types', async () => {
    stub({ [PATHS.fields]: () => json(200, fixture('page-fields')) });
    expect(await formFields(TOKEN, '7100000000000000001', '7200000000000000001')).toEqual([
      { key: 'Full name', type: 'name' },
      { key: 'Email', type: 'email' },
      { key: 'Phone number', type: 'phone_number' },
      { key: 'Which treatment?', type: 'custom' },
    ]);
  });

  it('subscribes to leads with our callback url', async () => {
    const seen = stub({ [PATHS.subscribe]: () => json(200, fixture('subscribe')) });
    await subscribeLeads(app, TOKEN, '7100000000000000001', 'https://api.test/webhooks/tiktok');
    expect(seen[0]?.path).toBe(PATHS.subscribe);
    expect(seen[0]?.query.toString()).not.toContain(app.appSecret);
    expect(JSON.parse(seen[0]?.body ?? '{}')).toEqual({
      app_id: app.appId,
      secret: app.appSecret,
      subscribe_entity: 'LEAD',
      callback_url: 'https://api.test/webhooks/tiktok',
      subscription_detail: { access_token: TOKEN, advertiser_id: '7100000000000000001' },
    });
  });
});

describe('leads', () => {
  it('reads one lead by id (⚑5) and normalises it; test leads are flagged (⚑4)', async () => {
    stub({ [PATHS.leadGet]: () => json(200, fixture('lead')) });
    const lead = await getLead(
      TOKEN,
      '7100000000000000001',
      '7200000000000000001',
      '7300000000000000001',
    );
    expect(lead).toMatchObject({
      id: '7300000000000000001',
      formId: '7200000000000000001',
      campaignName: 'Botox Nov',
      adId: '7500000000000000001',
      isTest: false,
    });
    expect(lead.fields.map((f) => f.type)).toEqual(['name', 'email', 'phone_number', 'custom']);
  });

  it('downloads leads through the export task: create, wait for SUCCEED, download', async () => {
    let polls = 0;
    const seen = stub({
      [PATHS.leadTask]: () => {
        // the same path serves create (POST) and status (GET): the stub tells them apart by call order
        polls += 1;
        return polls === 1
          ? json(200, fixture('lead-task-create'))
          : polls === 2
            ? json(200, { code: 0, data: { status: 'PROCESSING' } })
            : json(200, fixture('lead-task-status'));
      },
      [PATHS.leadTaskDownload]: () => json(200, fixture('lead-download')),
    });
    const leads = await downloadLeads(
      TOKEN,
      '7100000000000000001',
      '7200000000000000001',
      { from: new Date('2026-11-30T00:00:00Z'), to: new Date('2026-12-02T00:00:00Z') },
      { sleep: noSleep },
    );
    expect(leads.map((l) => [l.id, l.isTest])).toEqual([
      ['7300000000000000001', false],
      ['7300000000000000002', true],
    ]);
    expect(seen.map((s) => s.path)).toEqual([
      PATHS.leadTask,
      PATHS.leadTask,
      PATHS.leadTask,
      PATHS.leadTaskDownload,
    ]);
    expect(JSON.parse(seen[0]?.body ?? '{}')).toMatchObject({
      start_time: '2026-11-30T00:00:00.000Z',
      end_time: '2026-12-02T00:00:00.000Z',
    });
  });

  it('a task that never finishes is unavailable after the bounded wait (the next poll retries)', async () => {
    let n = 0;
    stub({
      [PATHS.leadTask]: () => {
        n += 1;
        return n === 1
          ? json(200, fixture('lead-task-create'))
          : json(200, { code: 0, data: { status: 'PROCESSING' } });
      },
    });
    const slept: number[] = [];
    const out = await kindOf(
      downloadLeads(
        TOKEN,
        'a',
        'f',
        { from: new Date(), to: new Date() },
        {
          maxWaitMs: 9_000,
          intervalMs: 3_000,
          sleep: async (ms) => void slept.push(ms),
        },
      ),
    );
    expect(out.kind).toBe('unavailable');
    expect(slept).toEqual([3_000, 3_000]); // three status checks, two waits between them
  });

  it('a failed task is a refusal, not a retry', async () => {
    let n = 0;
    stub({
      [PATHS.leadTask]: () => {
        n += 1;
        return n === 1
          ? json(200, fixture('lead-task-create'))
          : json(200, { code: 0, data: { status: 'FAILED' } });
      },
    });
    const out = await kindOf(
      downloadLeads(TOKEN, 'a', 'f', { from: new Date(), to: new Date() }, { sleep: noSleep }),
    );
    expect(out.kind).toBe('rejected');
  });
});

describe('errors (⚑6 codes)', () => {
  const call = () => listAdvertisers(app, TOKEN);
  const cases: [string, () => Response, TiktokErrorKind, number | null][] = [
    ['an auth code in a 200 body', () => json(200, fixture('error-token')), 'auth', 40105],
    ['a permission code', () => json(200, fixture('error-permission')), 'permission', 40300],
    ['a rate-limit code', () => json(200, fixture('error-rate-limit')), 'rate_limit', 40100],
    ['HTTP 401 with no code', () => json(401, {}), 'auth', null],
    ['HTTP 403 with no code', () => json(403, {}), 'permission', null],
    ['HTTP 429 with no code', () => json(429, {}), 'rate_limit', null],
    ['an unknown refusal code', () => json(200, { code: 50001, message: 'x' }), 'rejected', 50001],
    ['HTTP 503', () => json(503, {}), 'unavailable', null],
    ['an unreadable success body', () => json(200, { nope: true }), 'unavailable', null],
    [
      'data in a shape we do not know',
      () => json(200, { code: 0, data: { list: 'x' } }),
      'unavailable',
      null,
    ],
  ];
  it.each(cases)('%s', async (_name, answer, kind, code) => {
    stub({ [PATHS.advertisers]: answer });
    expect(await kindOf(call())).toEqual({ kind, code });
  });

  it('a network failure and a timeout are unavailable', async () => {
    setTiktokFetch(async () => Promise.reject(new Error('socket hang up')));
    expect((await kindOf(call())).kind).toBe('unavailable');
  });

  it('only unavailable and rate_limit are transient: the queue retries those, never an auth refusal', () => {
    expect(isTransient(new TiktokError('unavailable'))).toBe(true);
    expect(isTransient(new TiktokError('rate_limit', 40100))).toBe(true);
    expect(isTransient(new TiktokError('auth', 40105))).toBe(false);
    expect(isTransient(new TiktokError('permission'))).toBe(false);
    expect(isTransient(new Error('x'))).toBe(false);
  });

  it('an error never carries the token, the secret, the url or the body', async () => {
    stub({
      [PATHS.token]: () =>
        json(200, { ...fixture<object>('error-token'), message: `bad ${TOKEN} ${app.appSecret}` }),
    });
    const err = await exchangeAuthCode(app, 'AUTHCODE').catch((e: unknown) => e);
    const text = JSON.stringify({
      m: (err as Error).message,
      s: String((err as Error).stack).slice(0, 200),
    });
    for (const secret of [TOKEN, app.appSecret, 'AUTHCODE', 'business-api.tiktok.com']) {
      expect(text).not.toContain(secret);
    }
  });
});
