import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { linkedinPack } from '../../../../tests/fixtures/linkedin/contract.ts';
import { snapchatPack } from '../../../../tests/fixtures/snapchat/contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import type { PolledPack } from '../../../../tests/helpers/polled-pack.ts';
import {
  collectingLog,
  polledCfg,
  signIn,
  superSession,
} from '../../../../tests/helpers/polled-world.ts';
import { getPool } from '../../../db/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { adapterByPlatform } from '../hub/registry.ts';

// F9b T7: health for LinkedIn and Snapchat: the database read (safe every 5 minutes) and the platform probe (about hourly).
// Real database; the network is stubbed, and the read must never use it.
const packs: PolledPack[] = [linkedinPack, snapchatPack];
const DAY = 86_400_000;
const raw = rawClient();
let w: World;
let session: ResolvedSession;

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  session = superSession(w);
  await raw.query(
    `delete from integrations where platform in ('linkedin', 'snapchat') and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query(
    `delete from lead_forms where external_form_id like 'linkedin:%' or external_form_id like 'snapchat:%'`,
  );
});
afterEach(() => {
  for (const p of packs) p.resetNetwork();
});
afterAll(async () => {
  await raw.query('delete from lead_forms where project_id in ($1, $2)', [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.end();
  await getPool().end();
});

describe.each(packs.map((p, i) => [p.platform, p, i] as const))(
  'polled health: %s',
  (_name, pack, index) => {
    const adapter = adapterByPlatform.get(pack.platform);
    if (!adapter?.health || !adapter.refresh) throw new Error(`${pack.platform} has no health`);
    const { health, refresh } = adapter;
    const project = () => (index === 0 ? w.a.projectId : w.b.projectId);
    const sink = collectingLog();
    let integrationId = '';
    const ref = () => ({ projectId: project(), integrationId });
    const NOTE = `${pack.platform}_access`;

    const set = (sql: string, params: unknown[] = []) =>
      raw.query(`update integrations set ${sql} where id = $1`, [integrationId, ...params]);

    beforeAll(async () => {
      pack.stub();
      const out = await signIn({ adapter, session, projectId: project() }, sink.log);
      integrationId = out.integrationId;
    });
    beforeEach(() => pack.stub());

    it('is not_connected with no row, and after sign-in until an ad account is chosen', async () => {
      expect(
        await health({ projectId: project(), integrationId: randomUUID() }, polledCfg),
      ).toMatchObject({ status: 'not_connected' });
      expect(await health(ref(), polledCfg)).toMatchObject({ status: 'not_connected' });
      await adapter.saveChoices?.(session, project(), [pack.accountIds[0]], polledCfg);
      pack.stub();
    });

    it('is connected, with no network call, when the token is fine and a lead came lately', async () => {
      await set(`last_data_at = now()`);
      expect(await health(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      expect(pack.seen()).toHaveLength(0);
    });

    it.runIf(pack.platform === 'linkedin')(
      'asks for attention 3 days before the 60-day token ends, and breaks once it has',
      async () => {
        const at = (ms: number) => new Date(Date.now() + ms);
        await raw.query(
          `update integration_tokens set expires_at = $2 where integration_id = $1 and account_ref = 'oauth'`,
          [integrationId, at(3 * DAY - 60_000)],
        );
        expect(await health(ref(), polledCfg)).toEqual({
          status: 'needs_attention',
          note: 'expires_in_3_days',
        });
        await raw.query(
          `update integration_tokens set expires_at = $2 where integration_id = $1 and account_ref = 'oauth'`,
          [integrationId, at(-60_000)],
        );
        expect(await health(ref(), polledCfg)).toEqual({ status: 'broken', note: 'token_expired' });
        // an expired token beats a quiet account when both are true
        await set(`last_data_at = now() - interval '20 days'`);
        expect((await health(ref(), polledCfg)).status).toBe('broken');
        await raw.query(
          `update integration_tokens set expires_at = $2 where integration_id = $1 and account_ref = 'oauth'`,
          [integrationId, at(40 * DAY)],
        );
        await set(`last_data_at = now()`);
      },
    );

    it.runIf(pack.platform === 'linkedin')(
      'the warning starts inside the last 7 days of the 60-day sign-in and not before',
      async () => {
        const setExpiry = (ms: number) =>
          raw.query(
            `update integration_tokens set expires_at = $2 where integration_id = $1 and account_ref = 'oauth'`,
            [integrationId, new Date(Date.now() + ms)],
          );
        await setExpiry(7 * DAY - 60_000);
        expect(await health(ref(), polledCfg)).toEqual({
          status: 'needs_attention',
          note: 'expires_in_7_days',
        });
        await setExpiry(7 * DAY + 60_000);
        expect(await health(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
        await setExpiry(40 * DAY);
      },
    );

    it.runIf(pack.platform === 'snapchat')(
      'a 30-minute access token is renewed in the background: its end is never a health problem',
      async () => {
        const t = await raw.query<{ expires_at: Date | null }>(
          `select expires_at from integration_tokens where integration_id = $1 and account_ref = 'oauth'`,
          [integrationId],
        );
        expect(t.rows[0]?.expires_at).toBeNull();
        expect(await health(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      },
    );

    it('a token the platform refused is broken, whatever else is true', async () => {
      await set(`status = 'broken', note = $2, last_data_at = now()`, [NOTE]);
      expect(await health(ref(), polledCfg)).toEqual({ status: 'broken', note: NOTE });
      await set(`status = 'connected', note = null`);
    });

    it('asks for attention after 14 quiet days (15 is quiet, 13 is not), counted from creation when there was no lead', async () => {
      await set(`last_data_at = now() - interval '15 days'`);
      expect(await health(ref(), polledCfg)).toEqual({
        status: 'needs_attention',
        note: 'no_leads_14_days',
      });
      await set(`last_data_at = now() - interval '13 days'`);
      expect((await health(ref(), polledCfg)).status).toBe('connected');
      await set(`last_data_at = null, created_at = now() - interval '15 days'`);
      expect((await health(ref(), polledCfg)).status).toBe('needs_attention');
      await set(`last_data_at = now(), created_at = now()`);
    });

    it('a worker with no keyring cannot read the token: not_connected, no crash', async () => {
      expect(await health(ref(), { ...polledCfg, ring: null })).toEqual({
        status: 'not_connected',
        note: null,
      });
    });

    it('refresh skips, with no call, when the connection is not in live mode', async () => {
      await set(`mode = 'fixture'`);
      expect(await refresh(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      expect(pack.seen()).toHaveLength(0);
    });

    it('refresh skips when the app credentials are not on this worker', async () => {
      await set(`mode = 'live'`);
      const off = { ...polledCfg, [pack.platform]: null };
      expect(await refresh(ref(), off)).toEqual({ status: 'connected', note: null });
      expect(pack.seen()).toHaveLength(0);
    });

    it('in live mode a working token is connected; a refused one is broken; the platform being down proves nothing', async () => {
      await set(`mode = 'live'`);
      expect(await refresh(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      expect(pack.seen().map((s) => s.call)).toContain('accounts');

      pack.stub({ accounts: () => pack.fail.auth() });
      expect(await refresh(ref(), polledCfg)).toEqual({ status: 'broken', note: NOTE });

      await set(`status = 'broken', note = '${NOTE}', last_data_at = now()`);
      pack.stub();
      expect(await refresh(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      await set(`status = 'connected', note = null`);

      for (const answer of [pack.fail.down, pack.fail.rateLimit, pack.fail.permission]) {
        pack.stub({ accounts: () => answer() });
        expect(await refresh(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      }
      await set(`mode = 'fixture'`);
    });

    it.runIf(pack.platform === 'linkedin')(
      'a retired API version stays on the card, and the live probe sets it',
      async () => {
        await set(`status = 'broken', note = 'linkedin_version', last_data_at = now()`);
        expect(await health(ref(), polledCfg)).toEqual({
          status: 'broken',
          note: 'linkedin_version',
        });
        await set(`status = 'connected', note = null, mode = 'live', last_data_at = now()`);
        pack.stub({
          accounts: () =>
            new Response(JSON.stringify({ code: 'NONEXISTENT_VERSION' }), { status: 426 }),
        });
        expect(await refresh(ref(), polledCfg)).toEqual({
          status: 'broken',
          note: 'linkedin_version',
        });
        await set(`status = 'connected', note = null, mode = 'fixture'`);
      },
    );

    it.runIf(pack.platform === 'snapchat')(
      'a chosen form with no webhook asks for attention',
      async () => {
        const external = `${pack.prefix}health-no-webhook`;
        await set(`status = 'connected', note = null, last_data_at = now(), mode = 'fixture'`);
        await raw.query(
          `insert into lead_forms (project_id, integration_id, external_form_id, name, mapping) values ($1, $2, $3, 'Villa', '{}')`,
          [project(), integrationId, external],
        );
        try {
          expect(await health(ref(), polledCfg)).toEqual({
            status: 'needs_attention',
            note: 'snapchat_webhook_missing',
          });
          expect(pack.seen()).toHaveLength(0);
        } finally {
          await raw.query(`delete from lead_forms where external_form_id = $1`, [external]);
        }
        expect(await health(ref(), polledCfg)).toEqual({ status: 'connected', note: null });
      },
    );
  },
);
