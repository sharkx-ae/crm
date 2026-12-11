import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isTransient, LeadApiError } from '../_shared/api-error.ts';
import {
  authUrl,
  createFormWebhook,
  ensureFormWebhook,
  exchangeCode,
  LEAD_RETENTION_DAYS,
  listAccounts,
  listForms,
  listFormWebhooks,
  PATHS,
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

describe('webhook', () => {
  const URL_OURS = 'https://api.tech.sharkx.ae/webhooks/snapchat';
  const SECRET = '47941324-5cae-4344-ac10-6f7a9aa93c80';
  const created = {
    requestStatus: '200',
    webhookIntegrations: [
      {
        subRequestStatus: '200',
        webhookIntegration: {
          formId: FORM_1,
          integrationId: '26ed0a8c-27fd-4d28-aec7-9d21bcd0fae1',
          webhookUrl: URL_OURS,
          hmacSecret: SECRET,
        },
      },
    ],
  };
  const none = { requestStatus: '200', partnerIntegrations: [] };
  const foreign = {
    requestStatus: '200',
    partnerIntegrations: [
      {
        integrationId: 'e8351e8d-3c39-42f7-9f65-cf3cc0a55067',
        genericWebhookHandlerInfo: { webhookUrl: 'https://other.example.test/hook' },
      },
    ],
  };

  it('records the documented retention window and does not call a list-leads path', () => {
    expect(LEAD_RETENTION_DAYS).toBe(30);
    expect(PATHS).not.toHaveProperty('leads');
  });

  it('creates a webhook and returns the signing secret, with the secret only in the response we keep', async () => {
    stub((r) => (r.url.pathname.endsWith('/integrations') ? json(200, none) : json(200, created)));
    const out = await ensureFormWebhook(TOKEN, FORM_1, URL_OURS, false);
    expect(out).toEqual({ secret: SECRET });
    const post = reqs.find((r) => r.init.method === 'POST');
    expect(post?.url.pathname).toBe(`/v1/${PATHS.webhookCreate}`);
    expect(JSON.parse(String(post?.init.body))).toEqual({
      webhook_integrations: [{ form_id: FORM_1, webhook_url: URL_OURS }],
    });
    expect(JSON.stringify(post?.init.headers)).not.toContain(SECRET);
    expect(String(post?.init.body)).not.toContain(SECRET);
  });

  it('keeps the sealed secret when Snap already points at us', async () => {
    stub(() =>
      json(200, {
        partnerIntegrations: [
          {
            integrationId: '26ed0a8c-27fd-4d28-aec7-9d21bcd0fae1',
            genericWebhookHandlerInfo: { webhookUrl: URL_OURS },
          },
        ],
      }),
    );
    expect(await ensureFormWebhook(TOKEN, FORM_1, URL_OURS, true)).toEqual({ secret: null });
    expect(reqs.every((r) => r.init.method === 'GET')).toBe(true);
  });

  it('does not delete a webhook that points somewhere else', async () => {
    stub(() => json(200, foreign));
    expect(await ensureFormWebhook(TOKEN, FORM_1, URL_OURS, false)).toEqual({ taken: true });
    expect(reqs.some((r) => r.init.method === 'DELETE' || r.init.method === 'POST')).toBe(false);
  });

  it('replaces our own webhook when the secret was lost, then stores the new one', async () => {
    let n = 0;
    stub((r) => {
      n += 1;
      if (r.init.method === 'GET') {
        return json(200, {
          partnerIntegrations: [
            {
              integrationId: '26ed0a8c-27fd-4d28-aec7-9d21bcd0fae1',
              genericWebhookHandlerInfo: { webhookUrl: URL_OURS },
            },
          ],
        });
      }
      if (r.init.method === 'DELETE') return json(200, { request_status: 'SUCCESS' });
      return json(200, created);
    });
    expect(await ensureFormWebhook(TOKEN, FORM_1, URL_OURS, false)).toEqual({ secret: SECRET });
    expect(reqs.map((r) => r.init.method)).toEqual(['GET', 'DELETE', 'POST']);
    expect(n).toBe(3);
  });

  it('lists and creates with the bearer token, never the secret in the url', async () => {
    stub(() => json(200, none));
    await listFormWebhooks(TOKEN, FORM_1);
    expect(reqs[0]?.url.searchParams.get('partner_type')).toBe('PUBLIC_WEBHOOK');
    expect(reqs[0]?.url.toString()).not.toContain(TOKEN);
    stub(() => json(200, created));
    const made = await createFormWebhook(TOKEN, FORM_1, URL_OURS);
    expect(made.hmacSecret).toBe(SECRET);
    expect(reqs.at(-1)?.url.toString()).not.toContain(SECRET);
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
