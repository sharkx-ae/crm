import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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
import { withSystem } from '../../../lib/tenant/index.ts';
import { verifyState } from '../connect/state.ts';
import { getToken } from '../connect/store.ts';
import { adapterByPlatform } from '../hub/registry.ts';
import { OAUTH_REF, openSecret } from './account-forms.ts';
import { readCursor, writeCursor } from './poll.ts';

// F9b T4: connect for LinkedIn and Snapchat on docs-shape fixtures, through the registry only: sign in, ad account, forms,
// reconnect, form_taken, the awaiting row a seed leaves behind, and no secret anywhere. Real database and RLS; the
// network is stubbed. Each platform runs on its own client.
const packs: PolledPack[] = [linkedinPack, snapchatPack];

const WORDS = {
  linkedin: {
    noAccount: 'linkedin_account_missing',
    permission: 'linkedin_permission_missing',
    unavailable: 'linkedin_unavailable',
  },
  snapchat: {
    noAccount: 'snapchat_org_admin_missing',
    permission: 'snapchat_org_admin_missing',
    unavailable: 'snapchat_unavailable',
  },
} as const;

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
  'polled connect: %s',
  (_name, pack, index) => {
    const adapter = adapterByPlatform.get(pack.platform);
    if (!adapter?.oauth || !adapter.choices || !adapter.saveChoices) {
      throw new Error(`${pack.platform} has no connect slots`);
    }
    const { oauth, choices, saveChoices } = adapter;
    const words = WORDS[pack.platform];
    const project = () => (index === 0 ? w.a.projectId : w.b.projectId);
    const otherProject = () => (index === 0 ? w.b.projectId : w.a.projectId);
    const who = (projectId = project()) => ({ adapter, session, projectId });
    const sink = collectingLog();

    const row = async (projectId = project()) =>
      (
        await raw.query<{
          id: string;
          status: string;
          mode: string;
          account_label: string | null;
          note: string | null;
        }>(
          'select id, status, mode, account_label, note from integrations where project_id = $1 and platform = $2',
          [projectId, pack.platform],
        )
      ).rows[0];
    const audits = async (action: string, projectId = project()) =>
      (
        await raw.query(
          `select 1 from audit_log where project_id = $1 and action = $2 and meta->>'platform' = $3`,
          [projectId, action, pack.platform],
        )
      ).rowCount;
    const tokens = async (projectId = project()) =>
      (
        await raw.query<{ enc_value: string; account_ref: string }>(
          `select t.enc_value, t.account_ref from integration_tokens t join integrations i on i.id = t.integration_id
           where i.project_id = $1 and i.platform = $2 order by t.account_ref`,
          [projectId, pack.platform],
        )
      ).rows;
    const formRows = async (projectId = project()) =>
      (
        await raw.query<{ external_form_id: string; mapping: Record<string, string> }>(
          `select external_form_id, mapping from lead_forms where project_id = $1 and external_form_id like $2 order by external_form_id`,
          [projectId, `${pack.prefix}%`],
        )
      ).rows;
    const failure = async (p: Promise<unknown>) => {
      const err = (await p.then(
        () => null,
        (e: unknown) => e,
      )) as { code?: string; details?: { reason?: string } } | null;
      return { code: err?.code, reason: err?.details?.reason };
    };
    const secretOf = async (projectId = project()) => {
      const id = (await row(projectId))?.id as string;
      const t = await withSystem(projectId, (tx) =>
        getToken(tx, polledCfg.ring as NonNullable<typeof polledCfg.ring>, {
          projectId,
          integrationId: id,
          accountRef: OAUTH_REF,
        }),
      );
      return t ? openSecret(t.value) : null;
    };

    it('start refuses while the app is not configured, and writes nothing', async () => {
      pack.stub();
      const off = { ...polledCfg, [pack.platform]: null };
      expect(await failure(oauth.start(session, project(), off))).toMatchObject({
        reason: 'not_configured',
      });
      expect(await row()).toBeUndefined();
      expect(pack.seen()).toHaveLength(0);
    });

    it('a seeded awaiting row becomes fixture on connect, so the poll will not skip it', async () => {
      await raw.query(
        `insert into integrations (project_id, platform, status, mode) values ($1, $2, 'not_connected', 'awaiting')`,
        [project(), pack.platform],
      );
      const started = await oauth.start(session, project(), polledCfg);
      expect(started.integrationId).toBe((await row())?.id);
      expect((await row())?.mode).toBe('fixture');
    });

    it('start returns the sign-in url with a state signed for this platform; the secret is not in it', async () => {
      const started = await oauth.start(session, project(), polledCfg);
      const u = new URL(started.oauthUrl);
      const state = u.searchParams.get('state') as string;
      expect(verifyState(polledCfg.stateSecret, state, pack.platform)).toMatchObject({
        projectId: project(),
        userId: session.userId,
      });
      expect(u.searchParams.get('client_id')).toBe(polledCfg[pack.platform]?.clientId);
      expect(started.oauthUrl).not.toContain(polledCfg[pack.platform]?.clientSecret);
      expect(u.searchParams.get('redirect_uri')).toBe(
        `http://localhost:3000/api/oauth/${pack.platform}/callback`,
      );
    });

    it('a callback with a bad state, or a state another person started, is denied and writes nothing', async () => {
      pack.stub();
      const before = await tokens();
      const bad = await oauth.callback(
        polledCfg,
        session,
        { code: 'C', state: 'abc.def' },
        sink.log,
      );
      expect(bad).toEqual({ projectId: null, connected: false, reason: 'denied' });
      const manager: ResolvedSession = { ...session, userId: w.manager };
      const started = await oauth.start(manager, project(), polledCfg);
      const state = new URL(started.oauthUrl).searchParams.get('state') as string;
      expect(await oauth.callback(polledCfg, session, { code: 'C', state }, sink.log)).toEqual({
        projectId: null,
        connected: false,
        reason: 'denied',
      });
      expect(await tokens()).toEqual(before);
      expect(pack.seen()).toHaveLength(0);
    });

    it('a sign-in the person cancelled, or with no code, is denied', async () => {
      const started = await oauth.start(session, project(), polledCfg);
      const state = new URL(started.oauthUrl).searchParams.get('state') as string;
      expect(
        await oauth.callback(polledCfg, session, { error: 'access_denied', state }, sink.log),
      ).toEqual({ projectId: project(), connected: false, reason: 'denied' });
      expect(await oauth.callback(polledCfg, session, { state }, sink.log)).toEqual({
        projectId: project(),
        connected: false,
        reason: 'denied',
      });
    });

    it('a sign-in that shares no ad account says so in this platform’s words, with nothing stored', async () => {
      pack.stub({ accounts: () => pack.noAccounts() });
      const out = await signIn(who(), sink.log);
      expect(out.result).toEqual({
        projectId: project(),
        connected: false,
        reason: words.noAccount,
      });
      expect(await tokens()).toEqual([]);
      expect(await audits('integration.connected')).toBe(0);
    });

    it('a missing role is explained; a refused code is code_expired; the platform down is unavailable', async () => {
      pack.stub({ accounts: () => pack.fail.permission() });
      expect((await signIn(who(), sink.log)).result.reason).toBe(words.permission);
      pack.stub({ token: () => pack.fail.auth() });
      expect((await signIn(who(), sink.log)).result.reason).toBe('code_expired');
      pack.stub({ token: () => pack.fail.down() });
      expect((await signIn(who(), sink.log)).result.reason).toBe(words.unavailable);
      pack.stub({ token: () => pack.fail.rateLimit() });
      expect((await signIn(who(), sink.log)).result.reason).toBe(words.unavailable);
      expect(await tokens()).toEqual([]);
    });

    it.runIf(pack.platform === 'linkedin')(
      'a sign-in whose granted scopes lack the lead scope stops with a clear reason and stores nothing',
      async () => {
        const grant = (scope?: string) => () =>
          new Response(
            JSON.stringify({
              access_token: 'LIFIXTUREaccess0123456789',
              expires_in: 5184000,
              ...(scope ? { scope } : {}),
            }),
            { status: 200 },
          );
        pack.stub({ token: grant('r_ads') });
        const out = await signIn(who(), sink.log);
        expect(out.result).toEqual({
          projectId: project(),
          connected: false,
          reason: words.permission,
        });
        expect(await tokens()).toEqual([]);
        expect(await audits('integration.connected')).toBe(0);
        // the same sign-in with the lead scope (space-delimited, as the docs say) goes through; clean up for the next test
        pack.stub({ token: grant('r_marketing_leadgen_automation r_ads') });
        expect((await signIn(who(), sink.log)).result.connected).toBe(true);
        await raw.query(
          `delete from integration_tokens where integration_id in (select id from integrations where project_id = $1 and platform = $2)`,
          [project(), pack.platform],
        );
        await raw.query(
          `delete from audit_log where project_id = $1 and action = 'integration.connected'`,
          [project()],
        );
      },
    );

    it('the callback stores ONE sealed token, audits once, and is not connected until an ad account is chosen', async () => {
      pack.stub();
      const out = await signIn(who(), sink.log);
      expect(out.result).toEqual({ projectId: project(), connected: true, reason: null });
      const t = await tokens();
      expect(t.map((x) => x.account_ref)).toEqual([OAUTH_REF]);
      expect(await audits('integration.connected')).toBe(1);
      expect((await row())?.status).toBe('not_connected');
      expect(await secretOf()).toMatchObject({ accountId: null, ids: pack.accountIds });
    });

    it('lists the ad accounts the person shared, as accounts', async () => {
      pack.stub();
      const { choices: list } = await choices(project(), polledCfg);
      expect(list.map((c) => [c.id, c.kind])).toEqual(pack.accountIds.map((id) => [id, 'account']));
      expect(list.every((c) => c.label.length > 0)).toBe(true);
    });

    it('refuses two ad accounts, or one the person did not share', async () => {
      pack.stub();
      expect(
        await failure(saveChoices(session, project(), [...pack.accountIds], polledCfg)),
      ).toMatchObject({ code: 'VALIDATION', reason: 'choose_one_account' });
      expect(
        await failure(saveChoices(session, project(), ['not-shared'], polledCfg)),
      ).toMatchObject({
        code: 'VALIDATION',
        reason: 'choose_one_account',
      });
      expect((await row())?.status).toBe('not_connected');
    });

    it('choosing one connects it: label, sealed choice, one audit row, nothing asked of the platform to subscribe', async () => {
      pack.stub();
      await saveChoices(session, project(), [pack.accountIds[0]], polledCfg);
      const r = await row();
      expect(r).toMatchObject({ status: 'connected', mode: 'fixture', note: null });
      expect(r?.account_label?.length).toBeGreaterThan(0);
      expect(await secretOf()).toMatchObject({ accountId: pack.accountIds[0] });
      expect(await audits('integration.choices_saved')).toBe(1);
      expect(pack.seen().filter((s) => s.method === 'POST')).toHaveLength(0);
    });

    it('then lists the forms of that ad account', async () => {
      pack.stub();
      const { choices: list } = await choices(project(), polledCfg);
      expect(list.map((c) => [c.id, c.kind])).toEqual(pack.forms.map((id) => [id, 'form']));
    });

    it('a form the platform does not list for this ad account is refused', async () => {
      pack.stub();
      expect(await failure(saveChoices(session, project(), ['nope'], polledCfg))).toMatchObject({
        code: 'VALIDATION',
        reason: 'unknown_form',
      });
      expect(await formRows()).toEqual([]);
    });

    it('saving a form stores it as <platform>:<id> with a default mapping (one name, email, phone, the rest custom)', async () => {
      pack.stub();
      await saveChoices(session, project(), [pack.forms[0]], polledCfg);
      expect(await formRows()).toEqual([
        {
          external_form_id: pack.prefix + pack.forms[0],
          mapping: { FULL_NAME: 'name', EMAIL: 'email', PHONE_NUMBER: 'phone', Budget: 'custom' },
        },
      ]);
      expect(await audits('integration.choices_saved')).toBe(2);
    });

    it.runIf(pack.platform === 'snapchat')(
      'the saved form has a sealed webhook secret, and the missing leads path was not called',
      async () => {
        pack.stub();
        await saveChoices(session, project(), [pack.forms[0]], polledCfg);
        const refs = await tokens();
        expect(refs.some((t) => t.account_ref === `snap_wh:${pack.forms[0]}`)).toBe(true);
        expect(JSON.stringify(refs)).not.toContain('SC-HMAC-FIXTURE');
        expect(pack.seen().some((s) => s.url.pathname.includes('/leads'))).toBe(false);
        expect(pack.seen().some((s) => s.call === 'webhook')).toBe(true);
      },
    );

    it('the form still connects when the platform cannot give its questions (empty mapping)', async () => {
      let calls = 0;
      // The first forms call lists the forms; the one that follows (the questions) fails.
      pack.stub({ forms: () => (++calls === 1 ? pack.stubForms() : pack.fail.down()) });
      await saveChoices(session, project(), [pack.forms[1]], polledCfg);
      const second = (await formRows()).find(
        (f) => f.external_form_id === pack.prefix + pack.forms[1],
      );
      expect(second?.mapping).toEqual({});
    });

    it('a missing role while listing forms is explained, not a generic failure', async () => {
      pack.stub({ forms: () => pack.fail.permission() });
      expect(await failure(choices(project(), polledCfg))).toMatchObject({
        code: 'INTEGRATION_ERROR',
        reason: words.permission,
      });
      expect(
        await failure(saveChoices(session, project(), [pack.forms[0]], polledCfg)),
      ).toMatchObject({
        reason: words.permission,
      });
    });

    it('another client cannot take a form that is already connected (form_taken, nothing revealed)', async () => {
      pack.stub();
      const other = otherProject();
      await raw.query(`delete from integrations where project_id = $1 and platform = $2`, [
        other,
        pack.platform,
      ]);
      expect((await signIn(who(other), sink.log)).result.connected).toBe(true);
      await saveChoices(session, other, [pack.accountIds[0]], polledCfg);
      const err = await failure(saveChoices(session, other, [pack.forms[0]], polledCfg));
      expect(err).toEqual({ code: 'CONFLICT', reason: 'form_taken' });
      expect(await formRows(other)).toEqual([]);
      await raw.query(`delete from integrations where project_id = $1 and platform = $2`, [
        other,
        pack.platform,
      ]);
    });

    it('a reconnect refreshes the token only: the ad account, the forms and the poll cursor survive; a broken note clears', async () => {
      const id = (await row())?.id as string;
      const ring = polledCfg.ring as NonNullable<typeof polledCfg.ring>;
      const cursor = new Date('2026-12-02T10:00:00.000Z');
      await withSystem(project(), (tx) =>
        writeCursor(tx, ring, { projectId: project(), integrationId: id }, cursor),
      );
      await raw.query(`update integrations set status = 'broken', note = $2 where id = $1`, [
        id,
        `${pack.platform}_access`,
      ]);
      const label = (await row())?.account_label;
      const formsBefore = await formRows();
      pack.stub();
      expect((await signIn(who(), sink.log)).result.connected).toBe(true);
      expect(await row()).toMatchObject({ status: 'connected', note: null, account_label: label });
      expect(await secretOf()).toMatchObject({ accountId: pack.accountIds[0] });
      expect(await formRows()).toEqual(formsBefore);
      expect(
        await withSystem(project(), (tx) =>
          readCursor(tx, ring, { projectId: project(), integrationId: id }),
        ),
      ).toEqual(cursor);
      expect(await audits('integration.reconnected')).toBe(1);
    });

    it('refuses to report healthy when the chosen ad account is no longer shared by this person', async () => {
      const before = await tokens();
      const auditBefore = await audits('integration.reconnected');
      pack.stub({ accounts: pack.sharesOnly(pack.accountIds[1]) });
      const out = await signIn(who(), sink.log);
      expect(out.result).toEqual({
        projectId: project(),
        connected: false,
        reason: words.noAccount,
      });
      expect(await tokens()).toEqual(before);
      expect(await audits('integration.reconnected')).toBe(auditBefore);
    });

    it('no log line, audit row or error carries a token, the code, the state or the client secret; the stored token is not in clear', async () => {
      const state = (await oauth.start(session, project(), polledCfg)).oauthUrl;
      const rows = await raw.query(
        `select meta::text as m from audit_log where project_id = $1 and meta->>'platform' = $2`,
        [project(), pack.platform],
      );
      const everything = JSON.stringify([sink.lines, rows.rows, await tokens()]);
      for (const secret of [
        ...pack.secrets,
        'CODE',
        new URL(state).searchParams.get('state') as string,
        polledCfg[pack.platform]?.clientSecret as string,
      ]) {
        expect(everything).not.toContain(secret);
      }
    });
  },
);
