import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isTransient, LeadApiError } from '../_shared/api-error.ts';
import {
  API_BASE,
  authUrl,
  exchangeCode,
  listAccounts,
  listForms,
  listLeads,
  MAX_PAGES,
  renewToken,
  setSnapchatFetch,
  TOKEN_URL,
} from './api.ts';

// F9b T3: the Snapchat client on docs-shape fixtures: sign-in url, token exchange and renewal, ad accounts, forms, leads
// (paging that never leaves Snapchat's host), and the mapping of every failure. Nothing real is called.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../tests/fixtures/snapchat', `${name}.json`),
      'utf8',
    ),
  ) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const app = { clientId: 'snapchat-client-id-test', clientSecret: 'snapchat-secret-for-tests' };
const TOKEN = 'SCFIXTUREaccess0123456789';
const FORM_1 = 'f1000000-0000-4000-8000-000000000001';

type Req = { url: URL; init: RequestInit };
let reqs: Req[] = [];
function stub(answer: (req: Req) => Response | never) {
  reqs = [];
  setSnapchatFetch(async (input, init) => {
    const req = { url: new URL(input), init };
    reqs.push(req);
    return answer(req);
  });
}
afterEach(() => setSnapchatFetch(undefined));

describe('sign in and renewal', () => {
  it('builds the sign-in url with the client id, scope, state and redirect uri, and no secret', () => {
    const u = new URL(authUrl(app, 'http://localhost:3000/api/oauth/snapchat/callback', 'STATE.X'));
    expect(u.origin + u.pathname).toBe('https://accounts.snapchat.com/login/oauth2/authorize');
    expect(u.searchParams.get('client_id')).toBe(app.clientId);
    expect(u.searchParams.get('state')).toBe('STATE.X');
    expect(u.searchParams.get('scope')).toBe('snapchat-marketing-api');
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.toString()).not.toContain(app.clientSecret);
  });

  it('exchanges the code with a form-encoded POST; the access token ends in 30 minutes', async () => {
    stub(() => json(200, fixture('oauth-token')));
    const now = new Date('2026-12-03T00:00:00Z');
    const g = await exchangeCode(app, 'http://localhost:3000/cb', 'THECODE', now);
    expect(g).toEqual({
      accessToken: TOKEN,
      refreshToken: 'SCFIXTURErefresh0123456789',
      expiresAt: now.getTime() + 1_800_000,
    });
    const r = reqs[0] as Req;
    expect(`${r.url.origin}${r.url.pathname}`).toBe(TOKEN_URL);
    expect(r.url.search).toBe('');
    const body = new URLSearchParams(r.init.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('THECODE');
    expect(body.get('client_secret')).toBe(app.clientSecret);
  });

  it('renews with the refresh token and gets a new access token', async () => {
    stub(() => json(200, fixture('refresh-token')));
    const now = new Date('2026-12-03T01:00:00Z');
    const g = await renewToken(app, 'SCFIXTURErefresh0123456789', now);
    expect(g.accessToken).toBe('SCFIXTURErenewed0123456789');
    expect(g.expiresAt).toBe(now.getTime() + 1_800_000);
    const body = new URLSearchParams((reqs[0] as Req).init.body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('SCFIXTURErefresh0123456789');
  });

  it('a refused refresh token is auth (Reconnect), not a plain refusal; downtime is still downtime', async () => {
    stub(() => json(400, fixture('error-invalid-grant')));
    await expect(renewToken(app, 'x')).rejects.toMatchObject({ kind: 'auth' });
    stub(() => json(503, {}));
    await expect(renewToken(app, 'x')).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('a refused code at sign-in is a plain refusal (the connect says the code expired)', async () => {
    stub(() => json(400, fixture('error-invalid-grant')));
    await expect(exchangeCode(app, 'u', 'c')).rejects.toMatchObject({ kind: 'rejected' });
  });
});

describe('ad accounts and forms', () => {
  it('lists the ad accounts across the organizations, once each, with the token in a header', async () => {
    stub(() => json(200, fixture('organizations')));
    expect(await listAccounts(TOKEN)).toEqual([
      { id: 'ad000000-0000-4000-8000-000000000001', name: 'Falcon Properties (Snapchat)' },
      { id: 'ad000000-0000-4000-8000-000000000002', name: 'Falcon Second Account' },
    ]);
    const r = reqs[0] as Req;
    expect(r.url.pathname).toBe('/v1/me/organizations');
    expect(new Headers(r.init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(r.url.toString()).not.toContain(TOKEN);
  });

  it('a person with no ad account gets an empty list (the connect explains it)', async () => {
    stub(() => json(200, fixture('organizations-empty')));
    expect(await listAccounts(TOKEN)).toEqual([]);
  });

  it('lists the forms with their questions: a field type, or the label of a custom one', async () => {
    stub(() => json(200, fixture('lead-forms')));
    const forms = await listForms(TOKEN, 'ad000000-0000-4000-8000-000000000001');
    expect(forms.map((f) => [f.id, f.name])).toEqual([
      [FORM_1, 'Villa enquiries'],
      ['f1000000-0000-4000-8000-000000000002', 'Apartment viewing'],
    ]);
    expect(forms[0]?.fields).toEqual([
      { key: 'FIRST_NAME', type: 'FIRST_NAME' },
      { key: 'LAST_NAME', type: 'LAST_NAME' },
      { key: 'EMAIL', type: 'EMAIL' },
      { key: 'PHONE_NUMBER', type: 'PHONE_NUMBER' },
      { key: 'Budget', type: null },
    ]);
  });
});

describe('leads', () => {
  const window = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-03T00:00:00Z') };

  it('normalises each lead: id, form, time, campaign, ad, test flag and fields', async () => {
    stub(() => json(200, fixture('leads')));
    const { leads, truncated } = await listLeads(TOKEN, FORM_1, window);
    expect(truncated).toBe(false);
    expect(leads.map((l) => l.id)).toEqual(['SC-LEAD-0001', 'SC-LEAD-0002', 'SC-LEAD-0003']);
    expect(leads[0]).toMatchObject({
      formId: FORM_1,
      createdAt: '2026-12-02T10:15:00.000Z',
      campaign: 'Villas December',
      adId: 'ab000000-0000-4000-8000-000000000001',
      isTest: false,
    });
    expect(leads[0]?.fields).toContainEqual({ name: 'EMAIL', value: 'omar@example.test' });
    expect(leads[1]?.isTest).toBe(true);
    expect(leads[2]?.campaign).toBeNull();
  });

  it('asks for the window as ISO times, for this form', async () => {
    stub(() => json(200, { leads: [] }));
    await listLeads(TOKEN, FORM_1, window);
    const r = reqs[0] as Req;
    expect(r.url.pathname).toBe(`/v1/lead_generation_forms/${FORM_1}/leads`);
    expect(r.url.searchParams.get('start_time')).toBe('2026-12-01T00:00:00.000Z');
    expect(r.url.searchParams.get('end_time')).toBe('2026-12-03T00:00:00.000Z');
  });

  it('follows paging.next_link on Snapchat’s own host, and stops at the page cap', async () => {
    const lead = (id: string) => ({ lead: { id, fields: [] } });
    stub((r) =>
      r.url.searchParams.get('page') === '2'
        ? json(200, { leads: [lead('B')], paging: {} })
        : json(200, { leads: [lead('A')], paging: { next_link: `${API_BASE}x/leads?page=2` } }),
    );
    const two = await listLeads(TOKEN, FORM_1, window);
    expect(two.leads.map((l) => l.id)).toEqual(['A', 'B']);
    expect(two.truncated).toBe(false);
    expect(reqs).toHaveLength(2);

    stub(() =>
      json(200, { leads: [lead('Z')], paging: { next_link: `${API_BASE}x/leads?page=n` } }),
    );
    // A next page still promised after the last one allowed: it says the window was not read in full.
    const capped = await listLeads(TOKEN, FORM_1, window);
    expect(reqs).toHaveLength(MAX_PAGES);
    expect(capped.truncated).toBe(true);
  });

  it('never sends the token to another host: an off-site next link is ignored', async () => {
    stub(() =>
      json(200, {
        leads: [{ lead: { id: 'A', fields: [] } }],
        paging: { next_link: 'https://evil.example.test/steal' },
      }),
    );
    const off = await listLeads(TOKEN, FORM_1, window);
    expect(off.leads).toHaveLength(1);
    // Not followed, and not treated as the last page: the cursor must stay put.
    expect(off.truncated).toBe(true);
    expect(reqs).toHaveLength(1);
  });

  it('a lead with no form id belongs to the form that was asked for; an unreadable time is null', async () => {
    stub(() => json(200, { leads: [{ lead: { id: 'A', created_at: 'not a date', fields: [] } }] }));
    expect((await listLeads(TOKEN, FORM_1, window)).leads).toEqual([
      expect.objectContaining({ formId: FORM_1, createdAt: null }),
    ]);
  });
});

describe('errors', () => {
  const kinds: [string, () => Response, string][] = [
    ['a refused token', () => json(401, fixture('error-token')), 'auth'],
    ['not being an organization admin', () => json(403, fixture('error-forbidden')), 'permission'],
    ['throttling', () => json(429, fixture('error-rate-limit')), 'rate_limit'],
    ['a server error', () => json(503, {}), 'unavailable'],
    ['any other refusal', () => json(400, { request_status: 'ERROR' }), 'rejected'],
  ];
  it.each(kinds)('%s is %s', async (_n, answer, kind) => {
    stub(answer);
    const err = await listAccounts(TOKEN).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LeadApiError);
    expect((err as LeadApiError).kind).toBe(kind);
  });

  it('a network failure and a body we cannot read are unavailable (retry)', async () => {
    stub(() => {
      throw new Error('socket hang up');
    });
    await expect(listAccounts(TOKEN)).rejects.toMatchObject({ kind: 'unavailable' });
    stub(() => json(200, { organizations: 'nope' }));
    await expect(listAccounts(TOKEN)).rejects.toMatchObject({ kind: 'unavailable' });
    expect(isTransient(new LeadApiError('unavailable'))).toBe(true);
    expect(isTransient(new LeadApiError('auth'))).toBe(false);
  });

  it('an error never carries a token, the secret, the url or the body', async () => {
    stub(() => json(401, { debug_message: `token ${TOKEN} bad`, secret: app.clientSecret }));
    const err = (await listAccounts(TOKEN).catch((e: unknown) => e)) as Error;
    const text = JSON.stringify([err.message, err.name, err.stack, { ...err }]);
    for (const secret of [TOKEN, app.clientSecret, 'snapchat.com', 'bad']) {
      expect(text).not.toContain(secret);
    }
  });
});
