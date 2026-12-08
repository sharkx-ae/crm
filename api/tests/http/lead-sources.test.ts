import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { parseKeyring } from '../../src/lib/crypto/index.ts';
import { memoryTransport, setEmailTransport } from '../../src/lib/email/index.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import type { ConnectConfig } from '../../src/modules/integrations/connect/config.ts';
import { signState } from '../../src/modules/integrations/connect/state.ts';
import { putToken } from '../../src/modules/integrations/connect/store.ts';
import { setGoogleFetch } from '../../src/modules/integrations/google/oauth.ts';
import {
  googleHealth,
  googleRefresh,
  processGoogleLead,
} from '../../src/modules/integrations/google/service.ts';
import { integrations } from '../../src/modules/integrations/hub/schema.ts';
import {
  healthOfExpiry,
  isTestLead,
  metaHealth,
  processLeadgen,
} from '../../src/modules/integrations/meta/service.ts';
import { leads } from '../../src/modules/leads/schema.ts';
import { webhookEvents } from '../../src/modules/webhooks/schema.ts';
import { setGraphFetch } from '../../src/modules/whatsapp/graph.ts';
import { makeWebhookProcess } from '../../src/worker/jobs/webhook-process.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, signInSuperAdmin } from '../helpers/http.ts';
import { metaTestEnv, TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../helpers/whatsapp.ts';

// F5 + F6, phase 1: the Meta and Google adapters on recorded payloads (docs/specs/F5-F6-technical-plan.md §9). No network:
// Graph and Google are stubbed with fixtures. Real leads, real routes, real RLS.
const root = join(import.meta.dirname, '..', 'fixtures');
const fixture = <T = unknown>(platform: 'meta' | 'google', name: string): T =>
  JSON.parse(readFileSync(join(root, platform, `${name}.json`), 'utf8')) as T;
const text = (platform: 'meta' | 'google', name: string): string =>
  readFileSync(join(root, platform, `${name}.json`), 'utf8');

const GOOGLE_ID = 'google-client-id.apps.test';
const GOOGLE_SECRET = 'google-client-secret-test';
const enqueue = vi.fn(async () => 'job-1');
const mail = memoryTransport();
const raw = rawClient();
let app: FastifyInstance;
let w: World;
let token: string;

const cfg = (): ConnectConfig => ({
  meta: { appId: TEST_APP_ID, appSecret: TEST_APP_SECRET, graphVersion: 'v27.0', limited: false },
  google: { clientId: GOOGLE_ID, clientSecret: GOOGLE_SECRET },
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
});
const log = { warn: () => undefined };

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  app = await buildApp(
    metaTestEnv({ GOOGLE_CLIENT_ID: GOOGLE_ID, GOOGLE_CLIENT_SECRET: GOOGLE_SECRET }),
    { enqueue: enqueue as never },
  );
  await app.ready();
  w = await seedWorld();
  // seedWorld gives each project placeholder integrations; start the two platforms from nothing.
  await raw.query(
    `delete from integrations where platform in ('meta', 'google') and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  token = (await signInSuperAdmin(app, mail)).token;
});
afterEach(() => {
  setGraphFetch(undefined);
  setGoogleFetch(undefined);
  enqueue.mockClear();
});
afterAll(async () => {
  await app.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, headers: asSession(token), payload });
const stateOf = (oauthUrl: string): string => new URL(oauthUrl).searchParams.get('state') as string;
/** The web app forwards the platform's return here with the person's session. */
const complete = (platform: 'meta' | 'google', oauthUrl: string, extra: object = {}) =>
  call('POST', `/oauth/${platform}/complete`, { code: 'CODE', state: stateOf(oauthUrl), ...extra });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

// ---- Meta ---------------------------------------------------------------------------------------------------------

type GraphCall = { method: string; path: string };
function stubMeta(over: Partial<Record<string, Response>> = {}) {
  const seen: GraphCall[] = [];
  setGraphFetch(async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace(/\/v\d+\.0/, '');
    seen.push({ method: init.method ?? 'GET', path });
    const hit = over[`${init.method} ${path}`];
    if (hit) return hit.clone();
    if (path === '/oauth/access_token') return json(200, fixture('meta', 'oauth-token'));
    if (path === '/me/accounts') return json(200, fixture('meta', 'pages'));
    if (path === '/debug_token') return json(200, fixture('meta', 'debug-token'));
    if (path.endsWith('/leadgen_forms')) return json(200, fixture('meta', 'forms'));
    if (path.endsWith('/subscribed_apps')) return json(200, fixture('meta', 'subscribe'));
    if (path === '/200000000000001') return json(200, fixture('meta', 'form-questions'));
    if (path === '/300000000000001') return json(200, fixture('meta', 'lead'));
    if (path === '/300000000000002') return json(200, fixture('meta', 'lead-test'));
    return json(404, { error: { code: 100 } });
  });
  return seen;
}

describe('F5 Meta: connect, choose, forms', () => {
  it('start returns a signed login url; the callback stores sealed page tokens and audits once', async () => {
    stubMeta();
    const started = await call('POST', `/projects/${w.a.projectId}/integrations/meta/connect`, {
      projectId: w.a.projectId,
    });
    expect(started.statusCode).toBe(200);
    const oauthUrl = started.json().oauthUrl as string;
    expect(oauthUrl).toContain('facebook.com');
    expect(oauthUrl).toContain('leads_retrieval');
    expect(started.json().release).toBe('fixture');

    const back = await complete('meta', oauthUrl);
    expect(back.statusCode).toBe(200);
    expect(back.json()).toEqual({ projectId: w.a.projectId, connected: true, reason: null });

    const tokens = await raw.query<{ enc_value: string; account_ref: string }>(
      `select t.enc_value, t.account_ref from integration_tokens t join integrations i on i.id = t.integration_id
       where i.project_id = $1 and i.platform = 'meta'`,
      [w.a.projectId],
    );
    expect(tokens.rows.map((r) => r.account_ref).sort()).toEqual([
      '100000000000001',
      '100000000000002',
    ]);
    for (const r of tokens.rows) {
      expect(r.enc_value.startsWith('v1.')).toBe(true);
      expect(r.enc_value).not.toContain('EAAFIXTURE');
    }
    const audits = await raw.query(
      `select 1 from audit_log where project_id = $1 and action = 'integration.connected' and meta->>'platform' = 'meta'`,
      [w.a.projectId],
    );
    expect(audits.rowCount).toBe(1);
  });

  it('with a lead config id the login url sends config_id and no scope', async () => {
    const configured = await buildApp(
      metaTestEnv({
        GOOGLE_CLIENT_ID: GOOGLE_ID,
        GOOGLE_CLIENT_SECRET: GOOGLE_SECRET,
        META_LEAD_CONFIG_ID: '424242',
      }),
      { enqueue: enqueue as never },
    );
    await configured.ready();
    try {
      const started = await configured.inject({
        method: 'POST',
        url: `/projects/${w.a.projectId}/integrations/meta/connect`,
        headers: asSession(token),
        payload: { projectId: w.a.projectId },
      });
      expect(started.statusCode).toBe(200);
      const q = new URL(started.json().oauthUrl as string).searchParams;
      expect(q.get('config_id')).toBe('424242');
      expect(q.has('scope')).toBe(false);
      expect(q.get('override_default_response_type')).toBe('true');
      expect(q.get('state')).toBeTruthy();
      expect(q.get('redirect_uri')).toBe('http://localhost:3000/api/oauth/meta/callback');
    } finally {
      await configured.close();
    }
  });

  it('rejects a callback with a forged, expired or foreign state: nothing stored', async () => {
    stubMeta();
    const before = await raw.query('select count(*)::int as n from integration_tokens');
    const denied = { projectId: null, connected: false, reason: 'denied' };
    const forged = await call('POST', '/oauth/meta/complete', { code: 'CODE', state: 'abc.def' });
    expect(forged.statusCode).toBe(200);
    expect(forged.json()).toEqual(denied);
    // A state this server signed, but for another person: whoever completes it must be the one who started it.
    const other = signState(cfg().stateSecret, {
      projectId: w.a.projectId,
      userId: randomUUID(),
      platform: 'meta',
    });
    const foreign = await call('POST', '/oauth/meta/complete', { code: 'CODE', state: other });
    expect(foreign.json()).toEqual(denied);
    // And a state signed for Google does not open the Meta callback.
    const google = signState(cfg().stateSecret, {
      projectId: w.a.projectId,
      userId: randomUUID(),
      platform: 'google',
    });
    expect(
      (await call('POST', '/oauth/meta/complete', { code: 'CODE', state: google })).json(),
    ).toEqual(denied);
    // No session at all: nothing is accepted.
    const anon = await app.inject({
      method: 'POST',
      url: '/oauth/meta/complete',
      payload: { code: 'CODE', state: other },
    });
    expect(anon.statusCode).toBeGreaterThanOrEqual(400);
    const after = await raw.query('select count(*)::int as n from integration_tokens');
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });

  it('lists the pages; choosing one subscribes it, drops the other token and connects', async () => {
    const seen = stubMeta();
    const pages = await call('GET', `/projects/${w.a.projectId}/integrations/meta/choices`);
    expect(pages.statusCode).toBe(200);
    expect(pages.json().choices).toEqual(
      expect.arrayContaining([
        { id: '100000000000001', label: 'Lumiere Aesthetics', kind: 'page' },
        { id: '100000000000002', label: 'Lumiere Studio', kind: 'page' },
      ]),
    );
    expect(pages.json().choices.some((c: { kind: string }) => c.kind === 'form')).toBe(false);

    const saved = await call('PUT', `/projects/${w.a.projectId}/integrations/meta/choices`, {
      projectId: w.a.projectId,
      ids: ['100000000000001'],
    });
    expect(saved.statusCode).toBe(200);
    expect(seen.some((c) => c.method === 'POST' && c.path.endsWith('/subscribed_apps'))).toBe(true);
    const row = await raw.query<{ status: string; account_label: string }>(
      `select status, account_label from integrations where project_id = $1 and platform = 'meta'`,
      [w.a.projectId],
    );
    expect(row.rows[0]).toEqual({ status: 'connected', account_label: 'Lumiere Aesthetics' });
    const tokens = await raw.query(
      `select 1 from integration_tokens t join integrations i on i.id = t.integration_id where i.project_id = $1 and i.platform = 'meta'`,
      [w.a.projectId],
    );
    expect(tokens.rowCount).toBe(1);
  });

  it('then lists active forms only, and saving a form stores it with a default mapping', async () => {
    stubMeta();
    const forms = await call('GET', `/projects/${w.a.projectId}/integrations/meta/choices`);
    const formChoices = forms.json().choices.filter((c: { kind: string }) => c.kind === 'form');
    expect(formChoices).toEqual([{ id: '200000000000001', label: 'Botox enquiry', kind: 'form' }]);

    const saved = await call('PUT', `/projects/${w.a.projectId}/integrations/meta/choices`, {
      projectId: w.a.projectId,
      ids: ['200000000000001'],
    });
    expect(saved.statusCode).toBe(200);
    const listed = await call('GET', `/projects/${w.a.projectId}/integrations/meta/forms`);
    expect(listed.json().forms).toEqual([
      {
        id: expect.any(String),
        name: 'Botox enquiry',
        mapping: { full_name: 'name', phone_number: 'phone', email: 'email', treatment: 'custom' },
      },
    ]);
  });

  it('another client cannot take the same form (form_taken)', async () => {
    stubMeta();
    // Client B connects its own Meta and tries to choose the form client A already holds.
    const started = await call('POST', `/projects/${w.b.projectId}/integrations/meta/connect`, {
      projectId: w.b.projectId,
    });
    await complete('meta', started.json().oauthUrl);
    await call('PUT', `/projects/${w.b.projectId}/integrations/meta/choices`, {
      projectId: w.b.projectId,
      ids: ['100000000000002'],
    });
    const clash = await call('PUT', `/projects/${w.b.projectId}/integrations/meta/choices`, {
      projectId: w.b.projectId,
      ids: ['200000000000001'],
    });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().error.details.reason).toBe('form_taken');
  });
});

describe('F5 Meta: reconnect', () => {
  const reconnect = async () => {
    const started = await call('POST', `/projects/${w.a.projectId}/integrations/meta/connect`, {
      projectId: w.a.projectId,
    });
    return complete('meta', started.json().oauthUrl);
  };
  const count = (action: string) =>
    raw.query('select 1 from audit_log where project_id = $1 and action = $2', [
      w.a.projectId,
      action,
    ]);

  it('refuses to report healthy when the chosen Page is no longer available to this person', async () => {
    const pages = fixture<{ data: unknown[] }>('meta', 'pages');
    stubMeta({ 'GET /me/accounts': json(200, { data: [pages.data[1]] }) });
    await raw.query(
      "update integrations set status = 'needs_attention', note = 'x' where project_id = $1 and platform = 'meta'",
      [w.a.projectId],
    );
    const res = await reconnect();
    expect(res.json()).toEqual({
      projectId: w.a.projectId,
      connected: false,
      reason: 'page_role_missing',
    });
    const row = await raw.query<{ status: string }>(
      "select status from integrations where project_id = $1 and platform = 'meta'",
      [w.a.projectId],
    );
    expect(row.rows[0]?.status).toBe('needs_attention'); // untouched
    expect((await count('integration.reconnected')).rowCount).toBe(0);
  });

  it('a reconnect by someone who can use the Page refreshes only that Page and audits once', async () => {
    stubMeta();
    const res = await reconnect();
    expect(res.json()).toMatchObject({ connected: true });
    const refs = await raw.query<{ account_ref: string }>(
      "select t.account_ref from integration_tokens t join integrations i on i.id = t.integration_id where i.project_id = $1 and i.platform = 'meta'",
      [w.a.projectId],
    );
    expect(refs.rows.map((r) => r.account_ref)).toEqual(['100000000000001']);
    const row = await raw.query<{ status: string; note: string | null }>(
      "select status, note from integrations where project_id = $1 and platform = 'meta'",
      [w.a.projectId],
    );
    expect(row.rows[0]).toEqual({ status: 'connected', note: null });
    expect((await count('integration.reconnected')).rowCount).toBe(1);
  });
});

describe('F5 Meta: leadgen processing', () => {
  const lead = (externalId: string) =>
    withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(leads)
        .where(and(eq(leads.projectId, w.a.projectId), eq(leads.externalId, externalId))),
    );

  it('retrieves the lead and ingests it: answers mapped, campaign, ad id, source meta', async () => {
    stubMeta();
    const out = await processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log);
    expect(out).toEqual({ ingested: 1, skipped: {} });
    const [row] = await lead('300000000000001');
    expect(row).toMatchObject({ source: 'meta', campaign: 'Botox Nov', isTest: false });
    expect(row?.attribution).toMatchObject({ adId: '400000000000001' });
    const contact = await raw.query(`select name, email from contacts where id = $1`, [
      row?.contactId,
    ]);
    expect(contact.rows[0]).toMatchObject({ name: 'Sara Ahmed', email: 'sara@example.test' });
  });

  it('a duplicate delivery is one lead', async () => {
    stubMeta();
    await processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log);
    await processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log);
    expect(await lead('300000000000001')).toHaveLength(1);
  });

  it('a Lead Ads Testing Tool lead is flagged is_test', async () => {
    stubMeta();
    await processLeadgen(fixture('meta', 'leadgen-webhook-batch'), cfg(), log);
    const [row] = await lead('300000000000002');
    expect(row?.isTest).toBe(true);
    expect(isTestLead([{ value: '<test lead: dummy data for x>' }])).toBe(true);
    expect(isTestLead([{ value: 'Sara' }])).toBe(false);
  });

  it('a form nobody connected is skipped as unrouted, not retried', async () => {
    stubMeta();
    const payload = JSON.parse(text('meta', 'leadgen-webhook'));
    payload.entry[0].changes[0].value.form_id = '299999999999999';
    expect(await processLeadgen(payload, cfg(), log)).toEqual({
      ingested: 0,
      skipped: { unrouted: 1 },
    });
  });

  it('one unreadable item does not hold back the others in the same delivery', async () => {
    // Client B holds a form whose Page token cannot be read (corrupt value). Its item is permanent trouble; the item
    // for A's form, in the same delivery, must still be ingested.
    stubMeta();
    const ring = parseKeyring(TEST_ENC_KEY);
    const [bRow] = await withSystem(w.b.projectId, (tx) =>
      tx
        .select()
        .from(integrations)
        .where(and(eq(integrations.projectId, w.b.projectId), eq(integrations.platform, 'meta'))),
    );
    const integrationId = bRow?.id as string;
    const seal = (value: string) =>
      withSystem(w.b.projectId, (tx) =>
        putToken(tx, ring, {
          projectId: w.b.projectId,
          integrationId,
          accountRef: '100000000000002',
          value,
          expiresAt: null,
        }),
      );
    await raw.query(
      "insert into lead_forms (project_id, integration_id, external_form_id, name, mapping) values ($1, $2, '299000000000009', 'B form', '{}')",
      [w.b.projectId, integrationId],
    );
    await seal('not json');
    try {
      const payload = fixture<{ entry: { changes: { value: Record<string, unknown> }[] }[] }>(
        'meta',
        'leadgen-webhook-batch',
      );
      const first = payload.entry[0]?.changes[0]?.value as Record<string, unknown>;
      first.form_id = '299000000000009';
      first.page_id = '100000000000002';
      const out = await processLeadgen(payload, cfg(), log);
      expect(out).toEqual({ ingested: 1, skipped: { item_error: 1 } });
      expect(await lead('300000000000002')).toHaveLength(1);
    } finally {
      await seal(JSON.stringify({ t: 'EAAFIXTUREb', n: 'Lumiere Studio' }));
      await raw.query("delete from lead_forms where external_form_id = '299000000000009'");
    }
  });

  it('Graph throttling (code 17) retries instead of losing the lead', async () => {
    const limited = fixture<{ error: Record<string, unknown> }>('meta', 'error-deleted');
    limited.error.code = 17;
    stubMeta({ 'GET /300000000000001': json(400, limited) });
    await expect(processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log)).rejects.toThrow();
  });

  it('a lead deleted before retrieval is skipped as lead_gone', async () => {
    stubMeta({ 'GET /300000000000001': json(400, fixture('meta', 'error-deleted')) });
    expect(await processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log)).toEqual({
      ingested: 0,
      skipped: { lead_gone: 1 },
    });
  });

  it('Graph trouble (5xx) throws so the queue retries', async () => {
    stubMeta({ 'GET /300000000000001': json(503, {}) });
    await expect(processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log)).rejects.toThrow();
  });

  it('a revoked Page token marks the connection broken', async () => {
    stubMeta({ 'GET /300000000000001': json(400, fixture('meta', 'error-token')) });
    const out = await processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log);
    expect(out.skipped).toEqual({ page_access: 1 });
    const [row] = await withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(integrations)
        .where(and(eq(integrations.projectId, w.a.projectId), eq(integrations.platform, 'meta'))),
    );
    expect(row).toMatchObject({ status: 'broken', note: 'page_access' });
    expect(await metaHealth(w.a.projectId, row?.id as string)).toEqual({
      status: 'broken',
      note: 'page_access',
    });
  });
});

describe('F5 Meta: token expiry', () => {
  const now = new Date('2026-11-28T00:00:00Z');
  const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000);
  it('warns at 7 days or fewer (the PRD asks for at least 5), breaks when expired', () => {
    expect(healthOfExpiry(null, now)).toEqual({ status: 'connected', note: null });
    expect(healthOfExpiry(inDays(30), now).status).toBe('connected');
    expect(healthOfExpiry(inDays(7), now)).toEqual({
      status: 'needs_attention',
      note: 'expires_in_7_days',
    });
    expect(healthOfExpiry(inDays(5), now).status).toBe('needs_attention');
    expect(healthOfExpiry(inDays(-1), now)).toEqual({ status: 'broken', note: 'token_expired' });
  });
});

// ---- Google -------------------------------------------------------------------------------------------------------

function stubGoogle(over: { token?: Response } = {}) {
  setGoogleFetch(async (url) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return (over.token ?? json(200, fixture('google', 'token'))).clone();
    }
    if (url.startsWith('https://openidconnect.googleapis.com/'))
      return json(200, fixture('google', 'userinfo'));
    return json(404, {});
  });
}

let webhookKey = '';
let googleIntegrationId = '';

describe('F6 Google: connect, key, accounts', () => {
  it('start returns the consent url (offline access, Data Manager scope); the callback connects and issues a key', async () => {
    stubGoogle();
    const started = await call('POST', `/projects/${w.a.projectId}/integrations/google/connect`, {
      projectId: w.a.projectId,
    });
    expect(started.statusCode).toBe(200);
    const url = new URL(started.json().oauthUrl);
    expect(url.hostname).toBe('accounts.google.com');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('scope')).toContain('datamanager');

    const back = await complete('google', started.json().oauthUrl);
    expect(back.json()).toEqual({ projectId: w.a.projectId, connected: true, reason: null });

    const info = await call('GET', `/projects/${w.a.projectId}/integrations/google/webhook`);
    expect(info.statusCode).toBe(200);
    expect(info.json().url).toBe('http://localhost:4000/webhooks/google');
    webhookKey = info.json().key;
    expect(webhookKey.length).toBeGreaterThanOrEqual(32);

    const row = await raw.query<{ id: string; status: string; account_label: string }>(
      `select id, status, account_label from integrations where project_id = $1 and platform = 'google'`,
      [w.a.projectId],
    );
    googleIntegrationId = row.rows[0]?.id as string;
    expect(row.rows[0]).toMatchObject({
      status: 'connected',
      account_label: 'ads-admin@lumiere.test',
    });
    // The refresh token and the key are sealed, and the key is not in plain text anywhere in the database.
    const sealed = await raw.query<{ enc_value: string }>(
      `select enc_value from integration_tokens where integration_id = $1`,
      [googleIntegrationId],
    );
    expect(sealed.rowCount).toBe(2);
    for (const r of sealed.rows) expect(r.enc_value).not.toContain(webhookKey);
  });

  it('saves the Ads customer id (10 digits), and refuses anything else', async () => {
    const bad = await call('PUT', `/projects/${w.a.projectId}/integrations/google/choices`, {
      projectId: w.a.projectId,
      ids: ['123'],
    });
    expect(bad.statusCode).toBe(502);
    expect(bad.json().error.details.reason).toBe('invalid_customer');
    const ok = await call('PUT', `/projects/${w.a.projectId}/integrations/google/choices`, {
      projectId: w.a.projectId,
      ids: ['123-456-7890'],
    });
    expect(ok.statusCode).toBe(200);
    const row = await raw.query<{ account_label: string }>(
      `select account_label from integrations where id = $1`,
      [googleIntegrationId],
    );
    expect(row.rows[0]?.account_label).toBe('ads-admin@lumiere.test · 1234567890');
  });

  it('a reconnect issues a new key and the old one stops working', async () => {
    stubGoogle();
    const started = await call('POST', `/projects/${w.a.projectId}/integrations/google/connect`, {
      projectId: w.a.projectId,
    });
    await complete('google', started.json().oauthUrl);
    const info = await call('GET', `/projects/${w.a.projectId}/integrations/google/webhook`);
    const next = info.json().key as string;
    expect(next).not.toBe(webhookKey);
    const oldKey = await post(text('google', 'lead-search').replace('__KEY__', webhookKey));
    expect(oldKey.statusCode).toBe(401);
    webhookKey = next;
    const row = await raw.query<{ account_label: string }>(
      `select account_label from integrations where id = $1`,
      [googleIntegrationId],
    );
    expect(row.rows[0]?.account_label).toBe('ads-admin@lumiere.test · 1234567890'); // the account survives
  });
});

const post = (body: string) =>
  app.inject({
    method: 'POST',
    url: '/webhooks/google',
    headers: { 'content-type': 'application/json' },
    payload: body,
  });
const withKey = (name: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ ...JSON.parse(text('google', name)), google_key: webhookKey, ...over });
const events = () =>
  withSystem(null, (tx) =>
    tx.select().from(webhookEvents).where(eq(webhookEvents.provider, 'google')),
  );

describe('F6 Google: webhook receiver', () => {
  it('a wrong or missing key is a 401 and stores nothing', async () => {
    const before = (await events()).length;
    expect(
      (await post(withKey('lead-search', { google_key: 'wrong-key-wrong-key-wrong-key-0000000' })))
        .statusCode,
    ).toBe(401);
    expect((await post(JSON.stringify({ lead_id: 'x' }))).statusCode).toBe(401);
    expect((await post('not json')).statusCode).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
    expect((await events()).length).toBe(before);
  });

  it('a valid delivery is stored (without the key), queued once, and answered 200', async () => {
    const res = await post(withKey('lead-search'));
    expect(res.statusCode).toBe(200);
    const [row] = (await events()).filter((e) =>
      JSON.stringify(e.payload).includes('GOOGLE-LEAD-SEARCH-0001'),
    );
    expect(row).toBeDefined();
    expect(JSON.stringify(row?.payload)).not.toContain(webhookKey);
    expect(row?.projectId).toBe(w.a.projectId);
    expect(enqueue).toHaveBeenCalledTimes(1);

    // The same bytes again are a duplicate: no second row.
    await post(withKey('lead-search'));
    const rows = (await events()).filter((e) =>
      JSON.stringify(e.payload).includes('GOOGLE-LEAD-SEARCH-0001'),
    );
    expect(rows).toHaveLength(1);
  });
});

describe('F6 Google: processing', () => {
  const event = async (name: string) => {
    await post(withKey(name));
    const id = String(JSON.parse(text('google', name)).lead_id);
    const [row] = (await events()).filter((e) => JSON.stringify(e.payload).includes(id));
    return row as NonNullable<typeof row>;
  };
  const leadOf = (externalId: string) =>
    withSystem(w.a.projectId, (tx) =>
      tx
        .select()
        .from(leads)
        .where(and(eq(leads.projectId, w.a.projectId), eq(leads.externalId, externalId))),
    );

  it('the first lead creates the form with a default mapping and keeps gclid and the campaign', async () => {
    const e = await event('lead-search');
    expect(await processGoogleLead(e)).toEqual({ ingested: true });
    const [row] = await leadOf('GOOGLE-LEAD-SEARCH-0001');
    expect(row).toMatchObject({ source: 'google', campaign: '8100000001', isTest: false });
    expect(row?.createdAt.toISOString()).toBe('2026-11-28T10:00:00.000Z');
    expect(row?.attribution).toMatchObject({ gclid: 'FIXTUREgclid0001' });
    const listed = await call('GET', `/projects/${w.a.projectId}/integrations/google/forms`);
    expect(listed.json().forms).toHaveLength(1);
    expect(listed.json().forms[0].mapping).toEqual({
      'Full Name': 'name',
      'User Email': 'email',
      'User Phone': 'phone',
      'Which treatment?': 'custom',
    });
    // The key row is never listed as a form.
    expect(JSON.stringify(listed.json())).not.toContain('gk:');
  });

  it('a duplicate lead id is one lead', async () => {
    const e = await event('lead-search');
    await processGoogleLead(e);
    expect(await leadOf('GOOGLE-LEAD-SEARCH-0001')).toHaveLength(1);
  });

  it('Send test data (is_test) is flagged; a lead without gclid is still ingested', async () => {
    await processGoogleLead(await event('lead-test'));
    expect((await leadOf('GOOGLE-LEAD-TEST-0003'))[0]?.isTest).toBe(true);
    await processGoogleLead(await event('lead-no-gclid'));
    const [row] = await leadOf('GOOGLE-LEAD-NOGCLID-0004');
    expect(row).toBeDefined();
    expect(row?.attribution ?? {}).not.toHaveProperty('gclid');
  });

  it('a YouTube-style form becomes its own form', async () => {
    await processGoogleLead(await event('lead-youtube'));
    const listed = await call('GET', `/projects/${w.a.projectId}/integrations/google/forms`);
    expect(listed.json().forms).toHaveLength(2);
  });

  it('forms only list for the client that owns them', async () => {
    const other = await call('GET', `/projects/${w.b.projectId}/integrations/google/forms`);
    expect(other.json().forms).toEqual([]);
  });
});

describe('F6 Google: form ids and retries', () => {
  it('a key holder cannot claim a Meta form id: Google forms live under their own namespace', async () => {
    const body = withKey('lead-search', {
      form_id: 200000000000001,
      lead_id: 'GOOGLE-LEAD-SQUAT-0009',
    });
    expect((await post(body)).statusCode).toBe(200);
    const [row] = (await events()).filter((e) => JSON.stringify(e.payload).includes('SQUAT-0009'));
    expect(await processGoogleLead(row as NonNullable<typeof row>)).toEqual({ ingested: true });
    const forms = await raw.query<{ external_form_id: string; platform: string }>(
      "select f.external_form_id, i.platform from lead_forms f join integrations i on i.id = f.integration_id where f.external_form_id like '%200000000000001' order by 1",
    );
    expect(forms.rows).toEqual([
      { external_form_id: '200000000000001', platform: 'meta' },
      { external_form_id: 'google:200000000000001', platform: 'google' },
    ]);
    // The Meta form still routes to the Meta connection.
    stubMeta();
    expect(await processLeadgen(fixture('meta', 'leadgen-webhook'), cfg(), log)).toMatchObject({
      ingested: 1,
    });
  });

  it('a retry repairs a delivery that was stored before its project was set', async () => {
    const body = withKey('lead-search', { lead_id: 'GOOGLE-LEAD-REPAIR-0010' });
    await post(body);
    await raw.query(
      "update webhook_events set project_id = null, processed_at = null where provider = 'google' and payload::text like '%REPAIR-0010%'",
    );
    expect((await post(body)).statusCode).toBe(200);
    const row = await raw.query<{ project_id: string | null }>(
      "select project_id from webhook_events where provider = 'google' and payload::text like '%REPAIR-0010%'",
    );
    expect(row.rows[0]?.project_id).toBe(w.a.projectId);
  });
});

describe('F6 Google: health', () => {
  const now = new Date();
  it('connected while the grant works; broken on invalid_grant; unchanged when Google is down', async () => {
    stubGoogle();
    await raw.query(`update integrations set mode = 'live' where id = $1`, [googleIntegrationId]);
    expect(await googleRefresh(w.a.projectId, googleIntegrationId, cfg(), now)).toEqual({
      status: 'connected',
      note: null,
    });
    stubGoogle({ token: json(400, fixture('google', 'token-revoked')) });
    expect(await googleRefresh(w.a.projectId, googleIntegrationId, cfg(), now)).toEqual({
      status: 'broken',
      note: 'google_access',
    });
    stubGoogle({ token: json(503, {}) });
    expect((await googleRefresh(w.a.projectId, googleIntegrationId, cfg(), now)).status).toBe(
      'connected',
    );
  });

  it('asks for attention after 14 quiet days', async () => {
    stubGoogle();
    await withSystem(w.a.projectId, (tx) =>
      tx
        .update(integrations)
        .set({ lastDataAt: new Date(Date.now() - 20 * 86_400_000) })
        .where(eq(integrations.id, googleIntegrationId)),
    );
    expect(await googleHealth(w.a.projectId, googleIntegrationId, cfg(), now)).toEqual({
      status: 'needs_attention',
      note: 'no_leads_14_days',
    });
  });
});

describe('webhook.process dispatcher', () => {
  const stored = async (provider: string, externalId: string, payload: unknown) =>
    withSystem(null, async (tx) => {
      const [row] = await tx
        .insert(webhookEvents)
        .values({ provider, externalId, payload })
        .returning({ id: webhookEvents.id });
      return row?.id as string;
    });
  const processed = (id: string) =>
    withSystem(null, async (tx) => {
      const [row] = await tx.select().from(webhookEvents).where(eq(webhookEvents.id, id));
      return row;
    });

  it('routes a Lead Ads delivery to the Meta handler and marks the row processed', async () => {
    const leadgen = vi.fn(async () => ({ note: null }));
    const google = vi.fn(async () => ({ note: null }));
    const run = makeWebhookProcess({ leadgen, google });
    const id = await stored('meta', `sha256:${Date.now()}-a`, { object: 'page', entry: [] });
    await run({ webhookEventId: id }, { id: 'j', retryCount: 0 });
    expect(leadgen).toHaveBeenCalledTimes(1);
    expect(google).not.toHaveBeenCalled();
    expect((await processed(id))?.processedAt).not.toBeNull();
  });

  it('hands a WhatsApp delivery to the WhatsApp processor, never to Lead Ads or Google', async () => {
    const leadgen = vi.fn(async () => ({ note: null }));
    const google = vi.fn(async () => ({ note: null }));
    const whatsapp = vi.fn(async () => ({
      status: 'processed' as const,
      error: null,
      counts: {},
    }));
    const run = makeWebhookProcess({ leadgen, google }, whatsapp);
    const id = await stored('meta', `sha256:${Date.now()}-b`, {
      object: 'whatsapp_business_account',
      entry: [],
    });
    await run({ webhookEventId: id }, { id: 'j', retryCount: 0 });
    expect(whatsapp).toHaveBeenCalledWith(id);
    expect(leadgen).not.toHaveBeenCalled();
    expect(google).not.toHaveBeenCalled();
    // The WhatsApp processor owns `processed_at` (lease and finalise): the dispatcher itself does not set it.
    expect((await processed(id))?.processedAt).toBeNull();
  });

  it('records skipped items in `error` and does not process a row twice; a thrown error leaves it for the retry', async () => {
    const leadgen = vi.fn(async () => ({ note: 'unrouted:1' }));
    const run = makeWebhookProcess({ leadgen, google: vi.fn(async () => ({ note: null })) });
    const id = await stored('meta', `sha256:${Date.now()}-c`, { object: 'page', entry: [] });
    await run({ webhookEventId: id }, { id: 'j', retryCount: 0 });
    await run({ webhookEventId: id }, { id: 'j', retryCount: 0 });
    expect(leadgen).toHaveBeenCalledTimes(1);
    expect((await processed(id))?.error).toBe('unrouted:1');

    const boom = makeWebhookProcess({
      leadgen: vi.fn(async () => {
        throw new Error('graph down');
      }),
      google: vi.fn(async () => ({ note: null })),
    });
    const id2 = await stored('meta', `sha256:${Date.now()}-d`, { object: 'page', entry: [] });
    await expect(boom({ webhookEventId: id2 }, { id: 'j', retryCount: 0 })).rejects.toThrow(
      'graph down',
    );
    expect((await processed(id2))?.processedAt).toBeNull();
  });
});

describe('route guards', () => {
  it('a client user connects its own client only (404 for another)', async () => {
    // staff reach both; the generic route guard (can + 404 for foreign) is covered in route-actions.test.ts
    const res = await call('GET', `/projects/${w.b.projectId}/integrations`);
    expect(res.statusCode).toBe(200);
    const cards = res.json().cards as {
      platform: string;
      connectEnabled: boolean;
      release: string;
    }[];
    for (const p of ['meta', 'google']) {
      const card = cards.find((c) => c.platform === p);
      expect(card?.connectEnabled).toBe(true);
      expect(card?.release).toBe('fixture');
    }
  });

  it('no token reaches the database in plain text', async () => {
    const all = await raw.query<{ enc_value: string }>(
      `select t.enc_value from integration_tokens t join integrations i on i.id = t.integration_id
       where i.platform in ('meta', 'google') and i.project_id in ($1, $2)`,
      [w.a.projectId, w.b.projectId],
    );
    for (const r of all.rows) {
      expect(r.enc_value.startsWith('v1.')).toBe(true);
      expect(r.enc_value).not.toMatch(/EAAFIXTURE|FIXTURErefresh/);
    }
    const forms = await raw.query<{ external_form_id: string }>(
      `select external_form_id from lead_forms where external_form_id like 'gk:%'`,
    );
    for (const f of forms.rows) expect(f.external_form_id).toMatch(/^gk:[0-9a-f]{64}$/);
  });
});
