import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { TEST_ENC_KEY } from '../../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../../db/index.ts';
import { parseKeyring } from '../../../lib/crypto/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { PATHS, setTiktokFetch } from './api.ts';
import { tiktokHealth, tiktokRefresh } from './health.ts';
import { NOTE_WEBHOOK_OFF, tiktokCallback, tiktokSaveChoices, tiktokStart } from './service.ts';

// F9a T7: TikTok health. `tiktokHealth` reads our own tables (no network); `tiktokRefresh` probes TikTok with the token.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../../tests/fixtures/tiktok', `${name}.json`),
      'utf8',
    ),
  ) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const DAY = 86_400_000;

const cfg: ConnectConfig = {
  meta: null,
  google: null,
  tiktok: { appId: '7000000000000', appSecret: 'tiktok-secret-for-tests' },
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
};
const raw = rawClient();
let w: World;
let projectId = '';
let integrationId = '';
let empty = ''; // an integration with no token at all
let session: ResolvedSession;
const now = new Date('2026-12-02T12:00:00Z');
const ref = () => ({ projectId, integrationId });
const log = { warn: () => undefined };

let calls = 0;
const stub = (over: Partial<Record<string, () => Response>> = {}) => {
  calls = 0;
  setTiktokFetch(async (url) => {
    calls += 1;
    const path = new URL(url).pathname.replace('/open_api/v1.3/', '');
    const hit = over[path];
    if (hit) return hit();
    if (path === PATHS.token) return json(200, fixture('oauth-token'));
    if (path === PATHS.advertisers) return json(200, fixture('advertisers'));
    if (path === PATHS.subscribe) return json(200, fixture('subscribe'));
    return json(404, {});
  });
};
const set = (sql: string, params: unknown[] = []) => raw.query(sql, [integrationId, ...params]);
// `clock` is the "now" the code under test reads: tiktokHealth takes `now`; tiktokRefresh reads the real clock.
const base = async (clock: Date = now) => {
  await set(
    `update integrations set status = 'connected', note = null, mode = 'fixture', last_data_at = $2, created_at = $3 where id = $1`,
    [new Date(clock.getTime() - 1 * DAY), new Date(clock.getTime() - 30 * DAY)],
  );
  await set(`update integration_tokens set expires_at = null where integration_id = $1`);
};

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  projectId = w.a.projectId;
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
  stub();
  const started = await tiktokStart(session, projectId, cfg);
  integrationId = started.integrationId;
  const state = new URL(started.oauthUrl).searchParams.get('state') as string;
  await tiktokCallback(cfg, session, { code: 'C', state }, log);
  await tiktokSaveChoices(session, projectId, ['7100000000000000001'], cfg);
  const e = await raw.query<{ id: string }>(
    `insert into integrations (project_id, platform, mode, status) values ($1, 'tiktok', 'fixture', 'connected') on conflict do nothing returning id`,
    [w.b.projectId],
  );
  empty = e.rows[0]?.id ?? '';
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

describe('F9a TikTok health (database read)', () => {
  it('connected, with no network call, when the token is fine and a lead came lately', async () => {
    await base();
    stub();
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({ status: 'connected', note: null });
    expect(calls).toBe(0);
  });

  it('is not_connected with no row, before an advertiser is chosen, and with no token', async () => {
    expect(await tiktokHealth({ projectId, integrationId: randomUUID() }, cfg, now)).toEqual({
      status: 'not_connected',
      note: null,
    });
    // a connected-looking row that has no token (seed data) is not connected either
    expect(
      await tiktokHealth({ projectId: w.b.projectId, integrationId: empty }, cfg, now),
    ).toEqual({
      status: 'not_connected',
      note: null,
    });
    await base();
    await set(`update integrations set status = 'not_connected' where id = $1`);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({ status: 'not_connected', note: null });
  });

  it('asks for attention 3 days before the token expires, and breaks once it has', async () => {
    await base();
    await set(`update integration_tokens set expires_at = $2 where integration_id = $1`, [
      new Date(now.getTime() + 3 * DAY),
    ]);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'needs_attention',
      note: 'expires_in_3_days',
    });
    await set(`update integration_tokens set expires_at = $2 where integration_id = $1`, [
      new Date(now.getTime() - 1000),
    ]);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'broken',
      note: 'token_expired',
    });
  });

  it('a token TikTok refused (tiktok_access) is broken, whatever else is true', async () => {
    await base();
    await set(`update integrations set status = 'broken', note = 'tiktok_access' where id = $1`);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'broken',
      note: 'tiktok_access',
    });
  });

  it('a quiet account does not hide a refused webhook subscription (R20 S3)', async () => {
    await base();
    await set(`update integrations set last_data_at = $2, note = $3 where id = $1`, [
      new Date(now.getTime() - 15 * DAY),
      NOTE_WEBHOOK_OFF,
    ]);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'needs_attention',
      note: NOTE_WEBHOOK_OFF,
    });
  });

  it('asks for attention after 14 quiet days (15 is quiet, 13 is not), counted from creation when there was no lead', async () => {
    await base();
    await set(`update integrations set last_data_at = $2 where id = $1`, [
      new Date(now.getTime() - 15 * DAY),
    ]);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'needs_attention',
      note: 'no_leads_14_days',
    });
    await set(`update integrations set last_data_at = $2 where id = $1`, [
      new Date(now.getTime() - 13 * DAY),
    ]);
    expect((await tiktokHealth(ref(), cfg, now)).status).toBe('connected');
    await set(`update integrations set last_data_at = null, created_at = $2 where id = $1`, [
      new Date(now.getTime() - 20 * DAY),
    ]);
    expect((await tiktokHealth(ref(), cfg, now)).status).toBe('needs_attention');
  });

  it('a form file that is too large needs attention, not a healthy card', async () => {
    await base();
    await set(`update integrations set note = 'zip_skipped' where id = $1`);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'needs_attention',
      note: 'zip_skipped',
    });
  });

  it('a refused webhook subscription needs attention, in plain terms (polling still brings the leads)', async () => {
    await base();
    await set(`update integrations set note = 'webhook_off' where id = $1`);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'needs_attention',
      note: 'webhook_off',
    });
  });

  it('reports the worst of several problems: an expired token beats a quiet account', async () => {
    await base();
    await set(`update integrations set last_data_at = $2 where id = $1`, [
      new Date(now.getTime() - 20 * DAY),
    ]);
    await set(`update integration_tokens set expires_at = $2 where integration_id = $1`, [
      new Date(now.getTime() - 1000),
    ]);
    expect(await tiktokHealth(ref(), cfg, now)).toEqual({
      status: 'broken',
      note: 'token_expired',
    });
  });
});

describe('F9a TikTok refresh (probes TikTok)', () => {
  it('skips, without a call, when the connection is not in live mode (fixtures never reach a real account)', async () => {
    await base(new Date());
    stub();
    expect(await tiktokRefresh(ref(), cfg)).toMatchObject({ status: 'connected' });
    expect(calls).toBe(0);
  });

  it('skips when there is no token', async () => {
    stub();
    await raw.query(`update integrations set mode = 'live' where id = $1`, [empty]);
    expect(await tiktokRefresh({ projectId: w.b.projectId, integrationId: empty }, cfg)).toEqual({
      status: 'not_connected',
      note: null,
    });
    expect(calls).toBe(0);
  });

  it('in live mode a working token is connected; a refused one is broken (tiktok_access)', async () => {
    await base(new Date());
    await set(`update integrations set mode = 'live' where id = $1`);
    stub();
    expect(await tiktokRefresh(ref(), cfg)).toMatchObject({ status: 'connected' });
    expect(calls).toBe(1);
    stub({ [PATHS.advertisers]: () => json(200, fixture('error-token')) });
    expect(await tiktokRefresh(ref(), cfg)).toEqual({ status: 'broken', note: 'tiktok_access' });
    await set(`update integrations set status = 'broken', note = 'tiktok_access' where id = $1`);
    stub();
    expect(await tiktokRefresh(ref(), cfg)).toMatchObject({ status: 'connected', note: null });
  });

  it('TikTok being down, throttling, or refusing a permission is not proof the token is bad', async () => {
    await base(new Date());
    await set(`update integrations set mode = 'live' where id = $1`);
    for (const answer of [
      () => json(503, {}),
      () => json(200, fixture('error-rate-limit')),
      () => json(200, fixture('error-permission')),
    ]) {
      stub({ [PATHS.advertisers]: answer });
      expect(await tiktokRefresh(ref(), cfg)).toMatchObject({ status: 'connected' });
    }
  });
});
