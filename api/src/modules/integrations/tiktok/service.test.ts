import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { TEST_ENC_KEY } from '../../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../../db/index.ts';
import { parseKeyring } from '../../../lib/crypto/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { getToken } from '../connect/store.ts';
import { PATHS, setTiktokFetch } from './api.ts';
import { tiktokAdapter } from './index.ts';
import { openSecret, tiktokFormId } from './service.ts';

// F9a T4: TikTok connect on docs-shape fixtures: callback, advertiser then forms, reconnect, form_taken, audits, no
// secrets in logs. Real database and RLS; the network is stubbed.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../tests/fixtures/tiktok', `${name}.json`),
      'utf8',
    ),
  ) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const ADV_A = '7100000000000000001';
const ADV_B = '7100000000000000002';
const FORM = '7200000000000000001';
const ACCESS = 'TTFIXTUREaccess0123456789';

const cfg: ConnectConfig = {
  meta: null,
  google: null,
  tiktok: { appId: '7000000000000', appSecret: 'tiktok-secret-for-tests' },
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
};
const oauth = tiktokAdapter.oauth as NonNullable<typeof tiktokAdapter.oauth>;
const choices = tiktokAdapter.choices as NonNullable<typeof tiktokAdapter.choices>;
const saveChoices = tiktokAdapter.saveChoices as NonNullable<typeof tiktokAdapter.saveChoices>;

const raw = rawClient();
let w: World;
let session: ResolvedSession;
const warnings: string[] = [];
const log = {
  warn: (o: Record<string, unknown>, m: string) => void warnings.push(JSON.stringify([o, m])),
};

/** The most backends that were "idle in transaction" at the moment of any TikTok call in this file (should stay 0). */
let maxIdleInTx = 0;
const idleInTx = async () =>
  (
    await raw.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid() and state like 'idle in transaction%'`,
    )
  ).rows[0]?.n ?? 0;

type Overrides = Partial<Record<string, () => Response>>;
const calls: string[] = [];
function stub(over: Overrides = {}) {
  calls.length = 0;
  setTiktokFetch(async (url) => {
    const path = new URL(url).pathname.replace('/open_api/v1.3/', '');
    calls.push(path);
    maxIdleInTx = Math.max(maxIdleInTx, await idleInTx());
    const hit = over[path];
    if (hit) return hit();
    if (path === PATHS.token) return json(200, fixture('oauth-token'));
    if (path === PATHS.advertisers) return json(200, fixture('advertisers'));
    if (path === PATHS.forms) return json(200, fixture('pages'));
    if (path === PATHS.fields) return json(200, fixture('page-fields'));
    if (path === PATHS.subscribe) return json(200, fixture('subscribe'));
    return json(404, {});
  });
}

const start = async (projectId: string) => {
  const started = await oauth.start(session, projectId, cfg);
  const state = new URL(started.oauthUrl).searchParams.get('state') as string;
  return { ...started, state };
};
const signIn = async (projectId: string, code = 'AUTHCODE') => {
  const { state } = await start(projectId);
  return oauth.callback(cfg, session, { code, state }, log);
};
const tiktokRow = async (projectId: string) =>
  (
    await raw.query(
      `select id, status, account_label, note from integrations where project_id = $1 and platform = 'tiktok'`,
      [projectId],
    )
  ).rows[0] as
    | { id: string; status: string; account_label: string | null; note: string | null }
    | undefined;
const auditCount = async (projectId: string, action: string) =>
  (
    await raw.query(
      `select 1 from audit_log where project_id = $1 and action = $2 and meta->>'platform' = 'tiktok'`,
      [projectId, action],
    )
  ).rowCount;
const tokenRows = async (projectId: string) =>
  (
    await raw.query<{ enc_value: string; account_ref: string }>(
      `select t.enc_value, t.account_ref from integration_tokens t join integrations i on i.id = t.integration_id
     where i.project_id = $1 and i.platform = 'tiktok'`,
      [projectId],
    )
  ).rows;
const reasonOf = async (p: Promise<unknown>) => {
  const err = (await p.then(
    () => null,
    (e: unknown) => e,
  )) as { code?: string; details?: { reason?: string } } | null;
  return { code: err?.code, reason: err?.details?.reason };
};

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  session = {
    userId: w.superAdmin,
    role: 'super_admin',
    projectIds: [],
    locale: 'en',
    stage: 'active',
    sessionId: randomUUID(),
    name: 'Super Admin',
    email: 'super-admin@test.local',
  };
  await raw.query(`delete from integrations where platform = 'tiktok' and project_id in ($1, $2)`, [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.query(`delete from lead_forms where external_form_id like 'tiktok:%'`);
});
afterEach(() => setTiktokFetch(undefined));
afterAll(async () => {
  await raw.query('delete from lead_forms where project_id in ($1, $2)', [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.end();
  await getPool().end();
});

describe('F9a TikTok connect: sign in', () => {
  it('start returns the portal url with a signed state; the secret is not in it', async () => {
    const started = await start(w.a.projectId);
    const url = new URL(started.oauthUrl);
    expect(url.origin + url.pathname).toBe('https://business-api.tiktok.com/portal/auth');
    expect(url.searchParams.get('app_id')).toBe('7000000000000');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/oauth/tiktok/callback',
    );
    expect(started.oauthUrl).not.toContain('tiktok-secret-for-tests');
    expect((await tiktokRow(w.a.projectId))?.status).toBe('not_connected');
  });

  it('start refuses while the app is not configured, and writes nothing for it', async () => {
    const off = { ...cfg, tiktok: null };
    expect(await reasonOf(oauth.start(session, w.b.projectId, off))).toEqual({
      code: 'INTEGRATION_ERROR',
      reason: 'not_configured',
    });
    expect(await tiktokRow(w.b.projectId)).toBeUndefined();
  });

  it('the callback stores ONE sealed token, audits once, and is not connected until an advertiser is chosen', async () => {
    stub();
    const out = await signIn(w.a.projectId);
    expect(out).toEqual({ projectId: w.a.projectId, connected: true, reason: null });
    const tokens = await tokenRows(w.a.projectId);
    expect(tokens.map((t) => t.account_ref)).toEqual(['oauth']);
    expect(tokens[0]?.enc_value.startsWith('v1.')).toBe(true);
    expect(tokens[0]?.enc_value).not.toContain('TTFIXTURE');
    expect(await auditCount(w.a.projectId, 'integration.connected')).toBe(1);
    expect((await tiktokRow(w.a.projectId))?.status).toBe('not_connected');
  });

  it('a callback with a bad state is denied and writes nothing', async () => {
    stub();
    const before = (await tokenRows(w.a.projectId)).length;
    const out = await oauth.callback(cfg, session, { code: 'AUTHCODE', state: 'abc.def' }, log);
    expect(out).toEqual({ projectId: null, connected: false, reason: 'denied' });
    expect((await tokenRows(w.a.projectId)).length).toBe(before);
  });

  it('a sign-in where TikTok shared no ad account is advertiser_missing, with nothing stored', async () => {
    stub({ [PATHS.token]: () => json(200, fixture('oauth-token-no-advertiser')) });
    const out = await signIn(w.b.projectId);
    expect(out).toEqual({
      projectId: w.b.projectId,
      connected: false,
      reason: 'advertiser_missing',
    });
    expect(await tokenRows(w.b.projectId)).toEqual([]);
  });

  it('a refused code is code_expired and TikTok being down is tiktok_unavailable; neither stores anything', async () => {
    stub({ [PATHS.token]: () => json(200, fixture('error-token')) });
    expect((await signIn(w.b.projectId)).reason).toBe('code_expired');
    stub({ [PATHS.token]: () => json(503, {}) });
    expect((await signIn(w.b.projectId)).reason).toBe('tiktok_unavailable');
    expect(await tokenRows(w.b.projectId)).toEqual([]);
  });
});

describe('F9a TikTok connect: advertiser, then forms', () => {
  it('lists the advertisers TikTok shared, as accounts', async () => {
    stub();
    expect(await choices(w.a.projectId, cfg)).toEqual({
      choices: [
        { id: ADV_A, label: 'Lumiere Aesthetics', kind: 'account' },
        { id: ADV_B, label: 'Lumiere Studio', kind: 'account' },
      ],
    });
  });

  it('refuses two advertisers, or one TikTok did not share', async () => {
    stub();
    for (const ids of [[ADV_A, ADV_B], ['9999'], []]) {
      expect(await reasonOf(saveChoices(session, w.a.projectId, ids, cfg))).toEqual({
        code: 'VALIDATION',
        reason: 'choose_one_advertiser',
      });
    }
    expect((await tiktokRow(w.a.projectId))?.status).toBe('not_connected');
  });

  it('choosing one connects it, subscribes the webhook and keeps the choice sealed with the token', async () => {
    stub();
    await saveChoices(session, w.a.projectId, [ADV_A], cfg);
    expect(calls).toContain(PATHS.subscribe);
    expect(await tiktokRow(w.a.projectId)).toMatchObject({
      status: 'connected',
      account_label: 'Lumiere Aesthetics',
      note: null,
    });
    const [token] = await tokenRows(w.a.projectId);
    expect(token?.enc_value).not.toContain(ADV_A);
    expect(await auditCount(w.a.projectId, 'integration.choices_saved')).toBe(1);
  });

  it('then lists the forms of that advertiser', async () => {
    stub();
    expect(await choices(w.a.projectId, cfg)).toEqual({
      choices: [
        { id: FORM, label: 'Botox enquiry', kind: 'form' },
        { id: '7200000000000000002', label: 'Fillers enquiry', kind: 'form' },
      ],
    });
  });

  it('saving a form stores it as tiktok:<id> with a default mapping from the field types', async () => {
    stub();
    await saveChoices(session, w.a.projectId, [FORM], cfg);
    const forms = await raw.query<{ external_form_id: string; name: string; mapping: unknown }>(
      `select external_form_id, name, mapping from lead_forms where project_id = $1 and external_form_id like 'tiktok:%'`,
      [w.a.projectId],
    );
    expect(forms.rows).toEqual([
      {
        external_form_id: tiktokFormId(FORM),
        name: 'Botox enquiry',
        mapping: {
          'Full name': 'name',
          Email: 'email',
          'Phone number': 'phone',
          'Which treatment?': 'custom',
        },
      },
    ]);
    expect(await auditCount(w.a.projectId, 'integration.choices_saved')).toBe(2);
  });

  it('a form TikTok does not list for this advertiser is refused', async () => {
    stub();
    expect(await reasonOf(saveChoices(session, w.a.projectId, ['123'], cfg))).toEqual({
      code: 'VALIDATION',
      reason: 'unknown_form',
    });
  });

  it('the form still connects when TikTok cannot give its questions (empty mapping)', async () => {
    stub({ [PATHS.fields]: () => json(503, {}) });
    await saveChoices(session, w.a.projectId, ['7200000000000000002'], cfg);
    const row = await raw.query<{ mapping: unknown }>(
      `select mapping from lead_forms where external_form_id = $1`,
      [tiktokFormId('7200000000000000002')],
    );
    expect(row.rows[0]?.mapping).toEqual({});
  });

  it('another client cannot take a form that is already connected (form_taken, nothing revealed)', async () => {
    stub();
    await signIn(w.b.projectId);
    await saveChoices(session, w.b.projectId, [ADV_A], cfg);
    expect(await reasonOf(saveChoices(session, w.b.projectId, [FORM], cfg))).toEqual({
      code: 'CONFLICT',
      reason: 'form_taken',
    });
    const mine = await raw.query(
      `select 1 from lead_forms where project_id = $1 and external_form_id like 'tiktok:%'`,
      [w.b.projectId],
    );
    expect(mine.rowCount).toBe(0);
  });

  it('a TikTok that lacks the Leads Retrieval permission is explained, not a generic failure', async () => {
    stub({ [PATHS.forms]: () => json(200, fixture('error-permission')) });
    expect(await reasonOf(choices(w.a.projectId, cfg))).toEqual({
      code: 'INTEGRATION_ERROR',
      reason: 'leads_permission_missing',
    });
    expect(await reasonOf(saveChoices(session, w.a.projectId, [FORM], cfg))).toEqual({
      code: 'INTEGRATION_ERROR',
      reason: 'leads_permission_missing',
    });
  });
});

describe('F9a TikTok connect: webhook subscription', () => {
  it('a refused subscription does not fail the connect: it is noted, and polling still works', async () => {
    const w2 = await seedWorld();
    stub({ [PATHS.subscribe]: () => json(200, { code: 50001, message: 'refused' }) });
    await signIn(w2.a.projectId);
    await saveChoices(session, w2.a.projectId, [ADV_B], cfg);
    expect(await tiktokRow(w2.a.projectId)).toMatchObject({
      status: 'connected',
      account_label: 'Lumiere Studio',
      note: 'webhook_off',
    });
  });
});

describe('F9a TikTok connect: reconnect', () => {
  it('a reconnect refreshes the token only: the chosen advertiser and the forms survive, one reconnected audit', async () => {
    stub({
      [PATHS.token]: () =>
        json(200, {
          ...fixture<object>('oauth-token'),
          data: { access_token: 'TTFIXTUREsecond0123456789', advertiser_ids: [ADV_A, ADV_B] },
        }),
    });
    await raw.query(
      `update integrations set status = 'needs_attention', note = 'expires_in_3_days' where project_id = $1 and platform = 'tiktok'`,
      [w.a.projectId],
    );
    const out = await signIn(w.a.projectId);
    expect(out).toEqual({ projectId: w.a.projectId, connected: true, reason: null });
    expect(await tiktokRow(w.a.projectId)).toMatchObject({
      status: 'connected',
      account_label: 'Lumiere Aesthetics',
      note: null,
    });
    expect(await auditCount(w.a.projectId, 'integration.reconnected')).toBe(1);
    const forms = await raw.query(
      `select 1 from lead_forms where project_id = $1 and external_form_id like 'tiktok:%'`,
      [w.a.projectId],
    );
    expect(forms.rowCount).toBe(2);
    // The new token is the one in use, and the choice is still there.
    const id = (await tiktokRow(w.a.projectId))?.id as string;
    const secret = await withSystem(w.a.projectId, async (tx) => {
      const t = await getToken(tx, parseKeyring(TEST_ENC_KEY), {
        projectId: w.a.projectId,
        integrationId: id,
        accountRef: 'oauth',
      });
      return t ? openSecret(t.value) : null;
    });
    expect(secret).toMatchObject({ token: 'TTFIXTUREsecond0123456789', advertiserId: ADV_A });
  });

  it('a reconnect keeps saying the webhook is off: signing in again does not fix a refused subscription', async () => {
    stub();
    await raw.query(
      `update integrations set note = 'webhook_off' where project_id = $1 and platform = 'tiktok'`,
      [w.a.projectId],
    );
    await signIn(w.a.projectId);
    expect((await tiktokRow(w.a.projectId))?.note).toBe('webhook_off');
    await raw.query(
      `update integrations set note = null where project_id = $1 and platform = 'tiktok'`,
      [w.a.projectId],
    );
  });

  it('refuses to report healthy when the chosen advertiser is no longer shared by this person', async () => {
    stub({
      [PATHS.token]: () =>
        json(200, {
          ...fixture<object>('oauth-token'),
          data: { access_token: 'TTFIXTUREother0123456789', advertiser_ids: [ADV_B] },
        }),
    });
    await raw.query(
      `update integrations set status = 'needs_attention', note = 'x' where project_id = $1 and platform = 'tiktok'`,
      [w.a.projectId],
    );
    const before = await auditCount(w.a.projectId, 'integration.reconnected');
    const out = await signIn(w.a.projectId);
    expect(out).toEqual({
      projectId: w.a.projectId,
      connected: false,
      reason: 'advertiser_missing',
    });
    expect((await tiktokRow(w.a.projectId))?.status).toBe('needs_attention'); // untouched
    expect(await auditCount(w.a.projectId, 'integration.reconnected')).toBe(before);
  });
});

describe('F9a TikTok connect: no secrets leave', () => {
  it('no log line or audit row carries a token, the auth code, the state or the app secret', async () => {
    stub({ [PATHS.token]: () => json(200, fixture('error-token')) });
    const { state } = await start(w.a.projectId);
    await oauth.callback(cfg, session, { code: 'AUTHCODE-SECRET', state }, log);
    const text = [
      ...warnings,
      JSON.stringify(
        (await raw.query(`select meta from audit_log where meta->>'platform' = 'tiktok'`)).rows,
      ),
    ].join('\n');
    expect(warnings.length).toBeGreaterThan(0);
    for (const secret of [
      ACCESS,
      'AUTHCODE-SECRET',
      state,
      'tiktok-secret-for-tests',
      'TTFIXTURE',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('the stored token never appears in plain text anywhere in the database', async () => {
    const all = await raw.query<{ enc_value: string }>(
      `select t.enc_value from integration_tokens t join integrations i on i.id = t.integration_id where i.platform = 'tiktok'`,
    );
    expect(all.rowCount).toBeGreaterThan(0);
    for (const r of all.rows) expect(r.enc_value.startsWith('v1.')).toBe(true);
  });

  it('TikTok is never asked while a database transaction is open (it would hold a pooled connection for the whole wait)', () => {
    expect(maxIdleInTx).toBe(0);
  });
});
