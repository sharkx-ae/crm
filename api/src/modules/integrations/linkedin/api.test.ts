import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isTransient, LeadApiError } from '../_shared/api-error.ts';
import {
  API_VERSION,
  API_VERSION_SUNSET,
  authUrl,
  exchangeCode,
  formIdOfUrn,
  listAccountIds,
  listAccounts,
  listForms,
  listLeads,
  MAX_PAGES,
  PATHS,
  setLinkedinFetch,
  TOKEN_URL,
} from './api.ts';

// F9b T3: the LinkedIn client on docs-shape fixtures: sign-in url, token exchange, accounts, forms, leads (paging, test flag),
// and the mapping of every failure. Nothing real is called.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../tests/fixtures/linkedin', `${name}.json`),
      'utf8',
    ),
  ) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const app = { clientId: 'linkedin-client-id-test', clientSecret: 'linkedin-secret-for-tests' };
const TOKEN = 'LIFIXTUREaccess0123456789';

type Req = { url: URL; init: RequestInit };
let reqs: Req[] = [];
function stub(answer: (req: Req) => Response | Promise<Response> | never) {
  reqs = [];
  setLinkedinFetch(async (input, init) => {
    const req = { url: new URL(input), init };
    reqs.push(req);
    return answer(req);
  });
}
afterEach(() => setLinkedinFetch(undefined));

describe('sign in', () => {
  it('builds the sign-in url with the client id, scopes, state and redirect uri, and no secret', () => {
    const u = new URL(authUrl(app, 'http://localhost:3000/api/oauth/linkedin/callback', 'STATE.X'));
    expect(u.origin + u.pathname).toBe('https://www.linkedin.com/oauth/v2/authorization');
    expect(u.searchParams.get('client_id')).toBe(app.clientId);
    expect(u.searchParams.get('state')).toBe('STATE.X');
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.searchParams.get('scope')).toContain('r_marketing_leadgen_automation');
    expect(u.toString()).not.toContain(app.clientSecret);
  });

  it('asks only for the two read scopes, space-delimited as %20, never rw_ads', () => {
    const raw = authUrl(app, 'http://localhost:3000/cb', 'S');
    expect(raw).toContain('scope=r_marketing_leadgen_automation%20r_ads');
    expect(raw).not.toContain('rw_ads');
    expect(raw).not.toContain('+');
  });

  it('pins an API version that is not past its documented sunset, and keeps the sunset date beside it', () => {
    expect(API_VERSION).toMatch(/^\d{6}$/);
    expect(API_VERSION_SUNSET).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(API_VERSION_SUNSET).getTime()).toBeGreaterThan(Date.parse('2026-12-09'));
    // a version is supported for at least a year after its month: the sunset cannot be earlier than that month plus 12
    const [y, m] = [Number(API_VERSION.slice(0, 4)), Number(API_VERSION.slice(4))];
    expect(new Date(API_VERSION_SUNSET).getTime()).toBeGreaterThanOrEqual(
      Date.UTC(y + 1, m - 1, 1),
    );
  });

  it('reads the granted scopes, space-delimited (the docs) or comma-separated, or null when not stated', async () => {
    stub(() =>
      json(200, { access_token: 'X'.repeat(12), scope: 'r_ads r_marketing_leadgen_automation' }),
    );
    expect((await exchangeCode(app, 'u', 'c')).scopes).toEqual([
      'r_ads',
      'r_marketing_leadgen_automation',
    ]);
    stub(() => json(200, fixture('oauth-token')));
    expect((await exchangeCode(app, 'u', 'c')).scopes).toEqual([
      'r_marketing_leadgen_automation',
      'r_ads',
    ]);
    stub(() => json(200, { access_token: 'X'.repeat(12), scope: 'a,b' }));
    expect((await exchangeCode(app, 'u', 'c')).scopes).toEqual(['a', 'b']);
    stub(() => json(200, { access_token: 'X'.repeat(12) }));
    expect((await exchangeCode(app, 'u', 'c')).scopes).toBeNull();
  });

  it('exchanges the code with a form-encoded POST: the secret travels in the body only', async () => {
    stub(() => json(200, fixture('oauth-token')));
    const now = new Date('2026-12-03T00:00:00Z');
    const g = await exchangeCode(app, 'http://localhost:3000/cb', 'THECODE', now);
    expect(g).toEqual({
      accessToken: TOKEN,
      refreshToken: 'LIFIXTURErefresh0123456789',
      expiresAt: new Date(now.getTime() + 5_183_999_000),
      scopes: ['r_marketing_leadgen_automation', 'r_ads'],
    });
    const r = reqs[0] as Req;
    expect(`${r.url.origin}${r.url.pathname}`).toBe(TOKEN_URL);
    expect(r.url.search).toBe('');
    expect(new Headers(r.init.headers).get('content-type')).toBe(
      'application/x-www-form-urlencoded',
    );
    const body = new URLSearchParams(r.init.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('THECODE');
    expect(body.get('client_secret')).toBe(app.clientSecret);
  });

  it('a token with no lifetime or refresh token is kept as it is', async () => {
    stub(() => json(200, { access_token: 'X'.repeat(12) }));
    expect(await exchangeCode(app, 'u', 'c')).toEqual({
      accessToken: 'X'.repeat(12),
      refreshToken: null,
      expiresAt: null,
      scopes: null,
    });
  });
});

describe('ad accounts and forms', () => {
  it('lists the ad account ids of the signed-in person, once each', async () => {
    stub(() => json(200, fixture('ad-account-users')));
    expect(await listAccountIds(TOKEN)).toEqual(['508123456', '508123457']);
    const r = reqs[0] as Req;
    expect(r.url.pathname).toBe(`/rest/${PATHS.accountUsers}`);
    expect(r.url.searchParams.get('q')).toBe('authenticatedUser');
  });

  it('sends the token in a header, never the url, with the version headers', async () => {
    stub(() => json(200, fixture('ad-account-users')));
    await listAccountIds(TOKEN);
    const r = reqs[0] as Req;
    const h = new Headers(r.init.headers);
    expect(h.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(h.get('linkedin-version')).toMatch(/^\d{6}$/);
    expect(h.get('x-restli-protocol-version')).toBe('2.0.0');
    expect(r.url.toString()).not.toContain(TOKEN);
  });

  it('names the accounts; one whose name cannot be read keeps its id', async () => {
    stub((r) =>
      r.url.pathname.endsWith('508123456')
        ? json(200, fixture('ad-account-508123456'))
        : json(404, {}),
    );
    expect(await listAccounts(TOKEN, ['508123456', '508123457'])).toEqual([
      { id: '508123456', name: 'Falcon Properties (LinkedIn)' },
      { id: '508123457', name: '' },
    ]);
  });

  it('a refused token while naming an account is not hidden', async () => {
    stub(() => json(401, fixture('error-token')));
    await expect(listAccounts(TOKEN, ['508123456'])).rejects.toMatchObject({ kind: 'auth' });
  });

  it('lists the forms of one ad account with their questions (predefined field, else name)', async () => {
    stub(() => json(200, fixture('lead-forms')));
    const forms = await listForms(TOKEN, '508123456');
    expect(forms.map((f) => [f.id, f.name])).toEqual([
      ['9001', 'Villa enquiries'],
      ['9002', 'Apartment viewing'],
    ]);
    expect([...(forms[0]?.questions.values() ?? [])]).toEqual([
      { key: 'FIRST_NAME', type: 'FIRST_NAME' },
      { key: 'LAST_NAME', type: 'LAST_NAME' },
      { key: 'EMAIL', type: 'EMAIL' },
      { key: 'PHONE_NUMBER', type: 'PHONE_NUMBER' },
      { key: 'Budget', type: null },
    ]);
    const r = reqs[0] as Req;
    expect(r.url.search).toContain(
      'owner=(sponsoredAccount:urn%3Ali%3AsponsoredAccount%3A508123456)',
    );
  });
});

describe('leads', () => {
  const window = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-03T00:00:00Z') };
  const formsOf = async () => {
    stub(() => json(200, fixture('lead-forms')));
    return listForms(TOKEN, '508123456');
  };

  it('normalises each lead: id, form, time, campaign, ad, test flag and answers keyed by question', async () => {
    const forms = await formsOf();
    stub(() => json(200, fixture('lead-form-responses')));
    const { leads, truncated } = await listLeads(TOKEN, '508123456', window, forms);
    expect(truncated).toBe(false);
    expect(leads.map((l) => [l.id, l.formId])).toEqual([
      ['LI-LEAD-0001', '9001'],
      ['LI-LEAD-0002', '9001'],
      ['LI-LEAD-0003', '9002'],
      ['LI-LEAD-OTHER', '9999'],
    ]);
    expect(leads[0]).toMatchObject({
      createdAt: new Date(1764670500000).toISOString(),
      campaign: '7001',
      adId: '8001',
      isTest: false,
      fields: [
        { name: 'FIRST_NAME', value: 'Layla' },
        { name: 'LAST_NAME', value: 'Mansour' },
        { name: 'EMAIL', value: 'layla@example.test' },
        { name: 'PHONE_NUMBER', value: '+971501112233' },
        { name: 'Budget', value: '2M AED' },
      ],
    });
    expect(leads[1]?.isTest).toBe(true);
  });

  it('reads the ad from associatedEntity.associatedCreative (the docs), and still from the older place', async () => {
    const forms = await formsOf();
    const base = {
      versionedLeadGenFormUrn: 'urn:li:versionedLeadGenForm:(urn:li:leadGenForm:9001,1)',
    };
    stub(() =>
      json(200, {
        elements: [
          {
            ...base,
            id: 'A',
            associatedEntity: { associatedCreative: 'urn:li:sponsoredCreative:55' },
          },
          {
            ...base,
            id: 'B',
            leadMetadata: { sponsoredLeadMetadata: { creative: 'urn:li:sponsoredCreative:66' } },
          },
          { ...base, id: 'C' },
        ],
      }),
    );
    const { leads } = await listLeads(TOKEN, '508123456', window, forms);
    expect(leads.map((l) => l.adId)).toEqual(['55', '66', null]);
  });

  it('paging the docs do not promise: a page with nothing new means start/count were ignored, so the window is NOT called read', async () => {
    const forms = await formsOf();
    const one = fixture<{ elements: unknown[] }>('lead-form-responses').elements[0] as {
      id: string;
    };
    const samePage = {
      elements: Array.from({ length: 100 }, (_, i) => ({ ...one, id: `SAME-${i}` })),
    };
    stub(() => json(200, samePage));
    const out = await listLeads(TOKEN, '508123456', window, forms);
    expect(reqs).toHaveLength(2);
    expect(out.leads).toHaveLength(100); // each lead once, never twice
    expect(out.truncated).toBe(true);
  });

  it('asks for the window in milliseconds, for this ad account, sponsored leads', async () => {
    const forms = await formsOf();
    stub(() => json(200, { elements: [] }));
    await listLeads(TOKEN, '508123456', window, forms);
    const q = (reqs[0] as Req).url.searchParams;
    expect(q.get('submittedAtTimeRange')).toBe(
      `(start:${window.from.getTime()},end:${window.to.getTime()})`,
    );
    expect(q.get('submittedAfterTimestamp')).toBeNull();
    expect(q.get('leadType')).toBe('(leadType:SPONSORED)');
    expect(q.get('owner')).toBe('(sponsoredAccount:urn:li:sponsoredAccount:508123456)');
  });

  it('follows the pages until one is short, and stops at the page cap', async () => {
    const forms = await formsOf();
    const one = fixture<{ elements: unknown[] }>('lead-form-responses').elements[0] as {
      id: string;
    };
    const full = (n: number) => ({
      elements: Array.from({ length: 100 }, (_, i) => ({ ...one, id: `P${n}-${i}` })),
    });
    stub((r) => {
      const start = Number(r.url.searchParams.get('start'));
      return json(200, start === 0 ? full(0) : { elements: [{ ...one, id: 'LAST' }] });
    });
    const short = await listLeads(TOKEN, '508123456', window, forms);
    expect(short.leads).toHaveLength(101);
    expect(short.truncated).toBe(false);
    expect(reqs).toHaveLength(2);

    // Every page full to the cap: it stops, and SAYS the window was not read in full.
    stub((r) => json(200, full(Number(r.url.searchParams.get('start')) + 1000)));
    const capped = await listLeads(TOKEN, '508123456', window, forms);
    expect(reqs).toHaveLength(MAX_PAGES);
    expect(capped.truncated).toBe(true);
    expect(capped.leads).toHaveLength(MAX_PAGES * 100);

    // A last page that is exactly full at the cap but the only one is not truncation (it was short).
    stub(() => json(200, { elements: [{ ...one, id: 'ONLY' }] }));
    expect((await listLeads(TOKEN, '508123456', window, forms)).truncated).toBe(false);
  });

  it('drops a response whose form id cannot be read; answers of an unknown question keep a safe key', async () => {
    const forms = await formsOf();
    stub(() =>
      json(200, {
        elements: [
          { id: 'A', versionedLeadGenFormUrn: 'urn:li:nothing', formResponse: { answers: [] } },
          {
            id: 'B',
            versionedLeadGenFormUrn: 'urn:li:versionedLeadGenForm:(urn:li:leadGenForm:9001,1)',
            formResponse: {
              answers: [
                { questionId: 77, answerDetails: { textQuestionAnswer: { answer: 'x' } } },
                { questionId: 5, answerDetails: { multipleChoiceAnswer: { options: ['a', 2] } } },
              ],
            },
          },
        ],
      }),
    );
    const { leads } = await listLeads(TOKEN, '508123456', window, forms);
    expect(leads.map((l) => l.id)).toEqual(['B']);
    expect(leads[0]?.fields).toEqual([
      { name: 'question_77', value: 'x' },
      { name: 'Budget', value: 'a, 2' },
    ]);
    expect(formIdOfUrn('urn:li:versionedLeadGenForm:(urn:li:leadGenForm:42,3)')).toBe('42');
  });
});

describe('errors', () => {
  const kinds: [string, () => Response, string][] = [
    ['a refused token', () => json(401, fixture('error-token')), 'auth'],
    ['a missing permission', () => json(403, fixture('error-permission')), 'permission'],
    ['throttling', () => json(429, fixture('error-rate-limit')), 'rate_limit'],
    ['a server error', () => json(503, {}), 'unavailable'],
    ['any other refusal', () => json(400, { message: 'bad' }), 'rejected'],
  ];
  it.each(kinds)('%s is %s', async (_n, answer, kind) => {
    stub(answer);
    const err = await listAccountIds(TOKEN).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LeadApiError);
    expect((err as LeadApiError).kind).toBe(kind);
  });

  it('a network failure, a timeout and a body we cannot read are unavailable', async () => {
    stub(() => {
      throw new Error('socket hang up');
    });
    await expect(listAccountIds(TOKEN)).rejects.toMatchObject({ kind: 'unavailable' });
    stub(() => new Response('<html>', { status: 200 }));
    await expect(listAccountIds(TOKEN)).rejects.toMatchObject({ kind: 'unavailable' });
    stub(() => json(200, { elements: 'nope' }));
    await expect(listAccountIds(TOKEN)).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('only unavailable and rate_limit are transient: the queue retries those, never a refused token', () => {
    expect(isTransient(new LeadApiError('unavailable'))).toBe(true);
    expect(isTransient(new LeadApiError('rate_limit'))).toBe(true);
    for (const k of ['auth', 'permission', 'rejected'] as const) {
      expect(isTransient(new LeadApiError(k))).toBe(false);
    }
  });

  it('an error never carries the token, the secret, the url or the body', async () => {
    stub(() => json(401, { message: `token ${TOKEN} revoked`, secret: app.clientSecret }));
    const err = (await listAccountIds(TOKEN).catch((e: unknown) => e)) as Error;
    const text = JSON.stringify([err.message, err.name, err.stack, { ...err }]);
    for (const secret of [TOKEN, app.clientSecret, 'linkedin.com', 'revoked']) {
      expect(text).not.toContain(secret);
    }
  });
});
