import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { asSession, signInSuperAdmin } from '../../../../tests/helpers/http.ts';
import { metaTestEnv } from '../../../../tests/helpers/whatsapp.ts';
import { buildApp } from '../../../app.ts';
import { getPool } from '../../../db/index.ts';
import { memoryTransport, setEmailTransport } from '../../../lib/email/index.ts';

// F9a T8: the hub card and Connect for TikTok, with its app credentials unset and set (plan D3). Real routes and database.
const mail = memoryTransport();
const raw = rawClient();
const enqueue = vi.fn(async () => 'job-1');
let off: FastifyInstance;
let on: FastifyInstance;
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
  await Promise.all([off.ready(), on.ready()]);
  w = await seedWorld();
  await raw.query(`delete from integrations where platform = 'tiktok' and project_id in ($1, $2)`, [
    w.a.projectId,
    w.b.projectId,
  ]);
  token = (await signInSuperAdmin(off, mail)).token;
});
afterAll(async () => {
  await Promise.all([off.close(), on.close()]);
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

  it('LinkedIn and Snapchat stay awaiting too (F9b)', async () => {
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
    const res = await call(on, 'POST', '/oauth/linkedin/complete', { code: 'X', state: 'abc.def' });
    expect(res.statusCode).toBe(422);
  });

  it('the forms route lists TikTok forms (none yet) and refuses a platform without them', async () => {
    const ok = await call(on, 'GET', `/projects/${w.a.projectId}/integrations/tiktok/forms`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().forms).toEqual([]);
    const no = await call(on, 'GET', `/projects/${w.a.projectId}/integrations/linkedin/forms`);
    expect(no.statusCode).toBe(422);
  });

  it('choices before any sign-in token are empty, not an error', async () => {
    const res = await call(on, 'GET', `/projects/${w.a.projectId}/integrations/tiktok/choices`);
    expect(res.statusCode).toBe(200);
    expect(res.json().choices).toEqual([]);
  });
});
