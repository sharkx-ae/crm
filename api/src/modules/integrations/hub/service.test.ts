import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { asSession, signInSuperAdmin } from '../../../../tests/helpers/http.ts';
import { metaTestEnv } from '../../../../tests/helpers/whatsapp.ts';
import { buildApp } from '../../../app.ts';
import { getPool } from '../../../db/index.ts';
import { memoryTransport, setEmailTransport } from '../../../lib/email/index.ts';

// F9a T8 / F9b T8: the hub card and Connect for TikTok, LinkedIn and Snapchat, with their app credentials unset and set
// (F9a plan D3, F9b plan D7). Real routes and database.
const mail = memoryTransport();
const raw = rawClient();
const enqueue = vi.fn(async () => 'job-1');
let off: FastifyInstance;
let on: FastifyInstance;
let polled: FastifyInstance;
let w: World;
let token: string;

type Card = {
  platform: string;
  release: string;
  connectEnabled: boolean;
  reasonKey: string | null;
};

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  off = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  on = await buildApp(
    metaTestEnv({ TIKTOK_APP_ID: '7000000000000', TIKTOK_APP_SECRET: 'tiktok-secret-for-tests' }),
    { enqueue: enqueue as never },
  );
  polled = await buildApp(
    metaTestEnv({
      LINKEDIN_CLIENT_ID: 'linkedin-client-id-test',
      LINKEDIN_CLIENT_SECRET: 'linkedin-secret-for-tests',
      SNAPCHAT_CLIENT_ID: 'snapchat-client-id-test',
      SNAPCHAT_CLIENT_SECRET: 'snapchat-secret-for-tests',
    }),
    { enqueue: enqueue as never },
  );
  await Promise.all([off.ready(), on.ready(), polled.ready()]);
  w = await seedWorld();
  await raw.query(
    `delete from integrations where platform in ('tiktok', 'linkedin', 'snapchat') and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  token = (await signInSuperAdmin(off, mail)).token;
});
afterAll(async () => {
  await Promise.all([off.close(), on.close(), polled.close()]);
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const call = (
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: object,
) => app.inject({ method, url, headers: asSession(token), payload });
const cards = async (app: FastifyInstance, projectId: string) =>
  (await call(app, 'GET', `/projects/${projectId}/integrations`)).json().cards as Card[];
const tiktokWrites = async (projectId: string) => ({
  rows: (
    await raw.query(`select 1 from integrations where project_id = $1 and platform = 'tiktok'`, [
      projectId,
    ])
  ).rowCount,
  audits: (
    await raw.query(
      `select 1 from audit_log where project_id = $1 and action = 'integration.connect_started' and meta->>'platform' = 'tiktok'`,
      [projectId],
    )
  ).rowCount,
});

describe('TikTok with no app credentials', () => {
  it('the card says awaiting, Connect is off with its reason', async () => {
    const card = (await cards(off, w.a.projectId)).find((c) => c.platform === 'tiktok');
    expect(card).toMatchObject({
      release: 'awaiting',
      connectEnabled: false,
      reasonKey: 'awaiting',
    });
  });

  it('Connect is refused and nothing is written', async () => {
    const res = await call(off, 'POST', `/projects/${w.a.projectId}/integrations/tiktok/connect`, {
      projectId: w.a.projectId,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details.reason).toBe('awaiting');
    expect(await tiktokWrites(w.a.projectId)).toEqual({ rows: 0, audits: 0 });
  });

  it('LinkedIn and Snapchat are awaiting too while their own credentials are unset (F9b)', async () => {
    const all = await cards(off, w.a.projectId);
    for (const p of ['linkedin', 'snapchat']) {
      expect(all.find((c) => c.platform === p)).toMatchObject({
        release: 'awaiting',
        connectEnabled: false,
      });
    }
  });
});

describe('TikTok with its app credentials set', () => {
  it('the card shows its own release (fixture, which the web shows as Test mode) and Connect is on', async () => {
    const card = (await cards(on, w.a.projectId)).find((c) => c.platform === 'tiktok');
    expect(card).toMatchObject({ release: 'fixture', connectEnabled: true, reasonKey: null });
  });

  it('Connect returns the portal url and the three steps, and audits connect_started once', async () => {
    const res = await call(on, 'POST', `/projects/${w.a.projectId}/integrations/tiktok/connect`, {
      projectId: w.a.projectId,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.release).toBe('fixture');
    expect(body.steps.map((s: { kind: string }) => s.kind)).toEqual(['oauth', 'select', 'mapping']);
    const url = new URL(body.oauthUrl);
    expect(url.origin + url.pathname).toBe('https://business-api.tiktok.com/portal/auth');
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(JSON.stringify(body)).not.toContain('tiktok-secret-for-tests');
    expect(await tiktokWrites(w.a.projectId)).toEqual({ rows: 1, audits: 1 });
  });

  it('the OAuth route accepts tiktok: a forged state is denied, nothing stored', async () => {
    const res = await call(on, 'POST', '/oauth/tiktok/complete', { code: 'X', state: 'abc.def' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ projectId: null, connected: false, reason: 'denied' });
  });

  it('the oauth route still refuses a platform with no sign-in', async () => {
    const res = await call(on, 'POST', '/oauth/whatsapp/complete', { code: 'X', state: 'abc.def' });
    expect(res.statusCode).toBe(422);
  });

  it('the forms route lists TikTok forms (none yet) and refuses a platform without them', async () => {
    const ok = await call(on, 'GET', `/projects/${w.a.projectId}/integrations/tiktok/forms`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().forms).toEqual([]);
    const no = await call(on, 'GET', `/projects/${w.a.projectId}/integrations/whatsapp/forms`);
    expect(no.statusCode).toBe(422);
  });

  it('choices before any sign-in token are empty, not an error', async () => {
    const res = await call(on, 'GET', `/projects/${w.a.projectId}/integrations/tiktok/choices`);
    expect(res.statusCode).toBe(200);
    expect(res.json().choices).toEqual([]);
  });
});

const writes = async (projectId: string, platform: string) => ({
  rows: (
    await raw.query('select 1 from integrations where project_id = $1 and platform = $2', [
      projectId,
      platform,
    ])
  ).rowCount,
  audits: (
    await raw.query(
      `select 1 from audit_log where project_id = $1 and action = 'integration.connect_started' and meta->>'platform' = $2`,
      [projectId, platform],
    )
  ).rowCount,
});

describe.each([
  ['linkedin', 'https://www.linkedin.com/oauth/v2/authorization', 'linkedin-secret-for-tests'],
  ['snapchat', 'https://accounts.snapchat.com/login/oauth2/authorize', 'snapchat-secret-for-tests'],
])('%s (F9b)', (platform, portal, secret) => {
  const base = () => `/projects/${w.a.projectId}/integrations/${platform}`;

  it('with no credentials Connect is refused and nothing is written', async () => {
    const res = await call(off, 'POST', `${base()}/connect`, { projectId: w.a.projectId });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details.reason).toBe('awaiting');
    expect(await writes(w.a.projectId, platform)).toEqual({ rows: 0, audits: 0 });
  });

  it('with its credentials set the card shows its own release (fixture: Test mode) and Connect is on', async () => {
    const card = (await cards(polled, w.a.projectId)).find((c) => c.platform === platform);
    expect(card).toMatchObject({ release: 'fixture', connectEnabled: true, reasonKey: null });
  });

  it('one platform being configured does not turn the other on', async () => {
    const other = platform === 'linkedin' ? 'snapchat' : 'linkedin';
    const card = (await cards(on, w.a.projectId)).find((c) => c.platform === other);
    expect(card).toMatchObject({ release: 'awaiting', connectEnabled: false });
  });

  it('Connect returns the sign-in url and the three steps, and audits connect_started once', async () => {
    const res = await call(polled, 'POST', `${base()}/connect`, { projectId: w.a.projectId });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.release).toBe('fixture');
    expect(body.steps.map((s: { kind: string }) => s.kind)).toEqual(['oauth', 'select', 'mapping']);
    const url = new URL(body.oauthUrl);
    expect(url.origin + url.pathname).toBe(portal);
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(await writes(w.a.projectId, platform)).toEqual({ rows: 1, audits: 1 });
  });

  it('the OAuth route accepts it: a forged state is denied, nothing stored', async () => {
    const res = await call(polled, 'POST', `/oauth/${platform}/complete`, {
      code: 'X',
      state: 'abc.def',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ projectId: null, connected: false, reason: 'denied' });
  });

  it('the forms route lists its forms (none yet); choices before any sign-in token are empty', async () => {
    const forms = await call(polled, 'GET', `${base()}/forms`);
    expect(forms.statusCode).toBe(200);
    expect(forms.json().forms).toEqual([]);
    const choices = await call(polled, 'GET', `${base()}/choices`);
    expect(choices.statusCode).toBe(200);
    expect(choices.json().choices).toEqual([]);
  });
});
