import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { googlePack } from '../../../../tests/fixtures/google/contract.ts';
import { linkedinPack } from '../../../../tests/fixtures/linkedin/contract.ts';
import { metaPack } from '../../../../tests/fixtures/meta/contract.ts';
import { snapchatPack } from '../../../../tests/fixtures/snapchat/contract.ts';
import { tiktokPack } from '../../../../tests/fixtures/tiktok/contract.ts';
import type { ContractCtx, ContractPack } from '../../../../tests/helpers/adapter-contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../../db/index.ts';
import { parseKeyring } from '../../../lib/crypto/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leads } from '../../leads/schema.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { verifyState } from '../connect/state.ts';
import { adapterByPlatform } from '../hub/registry.ts';
import { integrations } from '../hub/schema.ts';

// F9a · the one contract every lead adapter must keep (plan §2.4), run against each platform's fixture pack. Meta,
// Google, TikTok, LinkedIn and Snapchat. A pack says how its leads arrive (webhook or poll). Everything goes through the registry and the adapter's own slots:
// no platform name, no service function. No network: each pack stubs its platform with recorded-shape fixtures.
const packs: ContractPack[] = [metaPack, googlePack, tiktokPack, linkedinPack, snapchatPack];

const cfg: ConnectConfig = {
  meta: { appId: TEST_APP_ID, appSecret: TEST_APP_SECRET, graphVersion: 'v27.0', limited: false },
  google: { clientId: 'google-client-id.apps.test', clientSecret: 'google-client-secret-test' },
  tiktok: { appId: '7000000000000', appSecret: 'tiktok-secret-for-tests' },
  linkedin: { clientId: 'linkedin-client-id-test', clientSecret: 'linkedin-secret-for-tests' },
  snapchat: { clientId: 'snapchat-client-id-test', clientSecret: 'snapchat-secret-for-tests' },
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
};
const log = { warn: () => undefined };
const none = { meta: false, google: false, tiktok: false, linkedin: false, snapchat: false };

const raw = rawClient();
let w: World;
let session: ResolvedSession;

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
  // seedWorld gives each project placeholder integrations; start every platform from nothing. A form id is unique across
  // clients, so one that another test file left connected is freed first.
  await raw.query(
    `delete from integrations where platform in ('meta', 'google', 'tiktok', 'linkedin', 'snapchat') and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query('delete from lead_forms where external_form_id = any($1)', [
    packs.flatMap((p) => p.formIds),
  ]);
});
afterAll(async () => {
  // Leave nothing behind that another test file would trip over (the form ids above).
  await raw.query('delete from lead_forms where project_id in ($1, $2)', [
    w.a.projectId,
    w.b.projectId,
  ]);
  await raw.end();
  await getPool().end();
});

describe.each(packs.map((p, i) => [p.platform, p, i] as const))(
  'adapter contract: %s',
  (_name, pack, index) => {
    const adapter = adapterByPlatform.get(pack.platform);
    // Two clients for five platforms: a client holds one connection per platform, so no suite shares a row.
    const projectId = index % 2 === 0 ? () => w.a.projectId : () => w.b.projectId;
    const ctx = (): ContractCtx => {
      if (!adapter) throw new Error(`no adapter for ${pack.platform}`);
      return { adapter, session, projectId: projectId(), cfg };
    };
    let integrationId = '';

    beforeEach(() => pack.stubNetwork());
    afterEach(() => pack.resetNetwork());

    const leadsOf = () =>
      withSystem(projectId(), (tx) =>
        tx
          .select()
          .from(leads)
          .where(
            and(eq(leads.projectId, projectId()), eq(leads.externalId, pack.expected.externalId)),
          ),
      );
    const integrationRow = async () => {
      const [row] = await withSystem(projectId(), (tx) =>
        tx.select().from(integrations).where(eq(integrations.id, integrationId)),
      );
      return row;
    };
    const tokenCount = async () =>
      (
        await raw.query<{ n: number }>(
          'select count(*)::int as n from integration_tokens where project_id = $1',
          [projectId()],
        )
      ).rows[0]?.n;

    it('is registered, with steps that start with sign-in and end with the field mapping', () => {
      expect(adapter).toBeDefined();
      const kinds = adapter?.steps.map((s) => s.kind) ?? [];
      expect(kinds[0]).toBe('oauth');
      expect(kinds.at(-1)).toBe('mapping');
    });

    it('keeps Connect off, with a reason, when nothing is configured', () => {
      expect(adapter?.connectEnabled(none)).toBe(false);
      expect(adapter?.reasonKey).not.toBeNull();
    });

    it('oauth.start gives a url whose state is accepted for this platform only', async () => {
      const started = await adapter?.oauth?.start(session, projectId(), cfg);
      if (!started) throw new Error('no oauth slot');
      integrationId = started.integrationId;
      const state = new URL(started.oauthUrl).searchParams.get('state') as string;
      expect(verifyState(cfg.stateSecret, state, pack.platform)).toMatchObject({
        projectId: projectId(),
        userId: session.userId,
      });
      const other = pack.platform === 'meta' ? 'google' : 'meta';
      expect(verifyState(cfg.stateSecret, state, other)).toBeNull();
    });

    it('reports not_connected while there is no token', async () => {
      const health = await adapter?.health?.({ projectId: projectId(), integrationId }, cfg);
      expect(health).toMatchObject({ status: 'not_connected' });
    });

    it('oauth.callback with a bad state is denied and writes nothing', async () => {
      const before = await tokenCount();
      const out = await adapter?.oauth?.callback(
        cfg,
        session,
        { code: 'CODE', state: 'abc.def' },
        log,
      );
      expect(out).toEqual({ projectId: null, connected: false, reason: 'denied' });
      expect(await tokenCount()).toBe(before);
    });

    it('connects: a good callback, then the choices', async () => {
      const started = await adapter?.oauth?.start(session, projectId(), cfg);
      const state = new URL(started?.oauthUrl as string).searchParams.get('state') as string;
      const out = await adapter?.oauth?.callback(cfg, session, { code: 'CODE', state }, log);
      expect(out).toEqual({ projectId: projectId(), connected: true, reason: null });
      await pack.choose(ctx());
      expect((await integrationRow())?.status).toBe('connected');
    });

    it('turns one delivery into exactly one lead: source, mapped name, phone, email and form', async () => {
      const outcome = await pack.deliver({ ...ctx(), integrationId });
      expect(outcome).toEqual({ note: null });
      const rows = await leadsOf();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ source: pack.platform, formId: pack.expected.formId });
      const contact = await raw.query(
        'select name, phone_e164, email from contacts where id = $1',
        [rows[0]?.contactId],
      );
      expect(contact.rows[0]).toEqual({
        name: pack.expected.name,
        phone_e164: pack.expected.phone,
        email: pack.expected.email,
      });
    });

    it('the same delivery again is still one lead, and the hub knows when data last arrived', async () => {
      await pack.deliver({ ...ctx(), integrationId });
      expect(await leadsOf()).toHaveLength(1);
      expect((await integrationRow())?.lastDataAt).not.toBeNull();
    });

    it('reports broken once the platform refuses the stored token', async () => {
      await pack.revoke({ ...ctx(), integrationId });
      if (pack.platform === 'google' || pack.platform === 'snapchat') {
        // health() only reads the stored row. Google and Snapchat notice a revoked grant on refresh(),
        // and that probe runs only when the connection is in live mode. Snapchat has no list-leads call.
        await raw.query(`update integrations set mode = 'live' where id = $1`, [integrationId]);
        const probed = await adapter?.refresh?.({ projectId: projectId(), integrationId }, cfg);
        expect(probed).toMatchObject({
          status: 'broken',
          note: pack.platform === 'google' ? 'google_access' : 'snapchat_access',
        });
        return;
      }
      const health = await adapter?.health?.({ projectId: projectId(), integrationId }, cfg);
      expect(health).toMatchObject({ status: 'broken' });
    });
  },
);
