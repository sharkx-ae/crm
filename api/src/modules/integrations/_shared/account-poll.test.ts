import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { linkedinPack } from '../../../../tests/fixtures/linkedin/contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import type { PolledPack } from '../../../../tests/helpers/polled-pack.ts';
import {
  collectingLog,
  connectFully,
  polledCfg,
  superSession,
} from '../../../../tests/helpers/polled-world.ts';
import { getPool } from '../../../db/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import type { enqueue as Enqueue } from '../../../lib/queue/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { getToken, putToken } from '../connect/store.ts';
import { runPoll, sweepPolls } from '../hub/poll.ts';
import { adapterByPlatform } from '../hub/registry.ts';
import { OAUTH_REF, openSecret, sealSecret } from './account-forms.ts';
import { MAX_BACKFILL_MS, POLL_OVERLAP_MS, readCursor } from './poll.ts';

// F9b T5: LinkedIn leads by poll, on docs-shape fixtures: idempotent replays, only connected forms, the stored cursor
// and the backfill after a gap, one form failing without stopping the others, a refused token, and the seeded awaiting
// row. Snapchat has no list-leads call (its leads arrive by webhook) and is not in this suite. Real database and RLS;
// the network is stubbed.
const packs: PolledPack[] = [linkedinPack];
const raw = rawClient();
let w: World;
let session: ResolvedSession;

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  session = superSession(w);
  await raw.query(
    `delete from integrations where platform = 'linkedin' and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query(`delete from lead_forms where external_form_id like 'linkedin:%'`);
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

const MIN = 60_000;
const DAY = 86_400_000;

describe.each(packs.map((p, i) => [p.platform, p, i] as const))(
  'polled leads: %s',
  (_name, pack, index) => {
    const adapter = adapterByPlatform.get(pack.platform);
    if (!adapter?.poll) throw new Error(`${pack.platform} has no poll slot`);
    const poll = adapter.poll;
    const project = () => (index === 0 ? w.a.projectId : w.b.projectId);
    const sink = collectingLog();
    // LinkedIn lists an account's leads in one call; Snapchat lists each connected form's.
    const units = pack.platform === 'linkedin' ? 1 : 2;
    let integrationId = '';

    const run = (now?: Date) => poll(project(), integrationId, polledCfg, sink.log, now);
    const leadIds = async () =>
      (
        await raw.query<{ external_id: string; is_test: boolean }>(
          `select external_id, is_test from leads where project_id = $1 and source = $2 order by external_id`,
          [project(), pack.platform],
        )
      ).rows;
    const row = async () =>
      (
        await raw.query<{
          status: string;
          note: string | null;
          mode: string;
          last_data_at: Date | null;
        }>('select status, note, mode, last_data_at from integrations where id = $1', [
          integrationId,
        ])
      ).rows[0];
    const cursor = () =>
      withSystem(project(), (tx) =>
        readCursor(tx, polledCfg.ring as NonNullable<typeof polledCfg.ring>, {
          projectId: project(),
          integrationId,
        }),
      );
    const leadCalls = () => pack.seen().filter((s) => s.call === 'leads');
    /** What the leads calls of a run asked for, as a whole: the first start, the last end, and how many slices there were. */
    const spans = () => {
      const w = leadCalls().map((s) => pack.windowOf(s));
      return {
        from: new Date(Math.min(...w.map((x) => x.from.getTime()))),
        to: new Date(Math.max(...w.map((x) => x.to.getTime()))),
        slices: new Set(w.map((x) => x.from.getTime())).size,
      };
    };

    beforeAll(async () => {
      pack.stub();
      integrationId = await connectFully(
        pack,
        { adapter, session, projectId: project() },
        sink.log,
        2,
      );
    });
    // A run with a far-future `now` renews Snapchat's token as a side effect: every test starts from the sign-in token.
    const resetSecret = () =>
      withSystem(project(), async (tx) => {
        const ring = polledCfg.ring as NonNullable<typeof polledCfg.ring>;
        const ref = { projectId: project(), integrationId, accountRef: OAUTH_REF };
        const stored = await getToken(tx, ring, ref);
        if (!stored) throw new Error('no token');
        await putToken(tx, ring, {
          ...ref,
          value: sealSecret({
            ...openSecret(stored.value),
            token: pack.secrets[0] as string,
            refresh: pack.secrets[1] as string,
            accessExpiresAt: pack.platform === 'snapchat' ? Date.now() + 1_800_000 : null,
          }),
          expiresAt: stored.expiresAt,
        });
      });

    beforeEach(async () => {
      await resetSecret();
      // Two hours old: a first run is one slice, and a longer gap is made by the test through `now`.
      await raw.query(
        `update integrations set created_at = now() - interval '2 hours' where id = $1`,
        [integrationId],
      );
      await raw.query(`delete from leads where project_id = $1 and source = $2`, [
        project(),
        pack.platform,
      ]);
      await raw.query(
        `update integrations set status = 'connected', note = null, mode = 'fixture', last_data_at = null where id = $1`,
        [integrationId],
      );
      await raw.query(
        `delete from integration_tokens where integration_id = $1 and account_ref = 'poll_cursor'`,
        [integrationId],
      );
      pack.stub();
    });

    it('ingests the leads of every connected form: source, form, mapped contact, test flag; not a form nobody connected', async () => {
      const out = await run();
      expect(out).toEqual({ ingested: 3, note: null });
      expect((await leadIds()).map((l) => [l.external_id, l.is_test])).toEqual(
        [
          [pack.leads.form1[0], false],
          [pack.leads.form1[1], true],
          [pack.leads.form2, false],
        ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      );
      const first = await raw.query(
        `select l.form_id, c.name, c.phone_e164, c.email from leads l join contacts c on c.id = l.contact_id
         where l.project_id = $1 and l.external_id = $2`,
        [project(), pack.expected.externalId],
      );
      expect(first.rows[0]).toEqual({
        form_id: pack.expected.formId,
        name: pack.expected.name,
        phone_e164: pack.expected.phone,
        email: pack.expected.email,
      });
      if (pack.leads.other) {
        expect((await leadIds()).map((l) => l.external_id)).not.toContain(pack.leads.other);
      }
    });

    it('polling again is idempotent: nothing new, still one lead each', async () => {
      await run();
      expect(await run()).toEqual({ ingested: 0, note: null });
      expect(await leadIds()).toHaveLength(3);
    });

    it('sends the token in a header, once per call, never in a url', async () => {
      await run();
      for (const s of leadCalls()) {
        expect(s.headers.get('authorization')).toBe(`Bearer ${pack.secrets[0]}`);
        expect(s.url.toString()).not.toContain(pack.secrets[0] as string);
      }
      expect(leadCalls()).toHaveLength(units);
    });

    it('the hub’s “last lead” time moves for a new lead and does not move for one seen again', async () => {
      await run();
      expect((await row())?.last_data_at).not.toBeNull();
      const old = new Date('2026-11-01T08:00:00.000Z');
      await raw.query('update integrations set last_data_at = $2 where id = $1', [
        integrationId,
        old,
      ]);
      await run();
      expect((await row())?.last_data_at).toEqual(old);
    });

    it('stores the cursor after a clean run; the next run starts one overlap before it', async () => {
      const now1 = new Date();
      await run(now1);
      expect(await cursor()).toEqual(now1);
      pack.stub();
      const now2 = new Date(now1.getTime() + 15 * MIN);
      await run(now2);
      const w2 = pack.windowOf(leadCalls()[0] as NonNullable<ReturnType<typeof leadCalls>[0]>);
      expect(w2.from.getTime()).toBe(now1.getTime() - POLL_OVERLAP_MS);
      expect(w2.to).toEqual(now2);
      expect(await cursor()).toEqual(now2);
    });

    it('backfills after a gap, a day at a time: three days later it asks for the gap, a month later for no more than 14 days', async () => {
      const now1 = new Date();
      await run(now1);
      pack.stub();
      const now2 = new Date(now1.getTime() + 3 * DAY);
      await run(now2);
      expect(spans()).toEqual({
        from: new Date(now1.getTime() - POLL_OVERLAP_MS),
        to: now2,
        slices: 4, // 73 hours
      });
      expect(await cursor()).toEqual(now2);
      pack.stub();
      const now3 = new Date(now2.getTime() + 30 * DAY);
      await run(now3);
      expect(spans()).toEqual({
        from: new Date(now3.getTime() - MAX_BACKFILL_MS),
        to: now3,
        slices: 14,
      });
      expect(await cursor()).toEqual(now3);
    });

    it('a window with more leads than one run reads is not called done: it is said so, and the next run starts again from the cursor', async () => {
      pack.stub({ leads: (s) => pack.endlessLeads(s) });
      const out = await run();
      expect(out.note).toBe(`truncated:${units}`);
      expect(await cursor()).toBeNull();
      pack.stub();
      expect(await run()).toMatchObject({ note: null });
      expect(await cursor()).not.toBeNull();
    });

    it('a long gap that stops partway keeps what it read: the cursor moves to the end of the last slice read in full', async () => {
      const now1 = new Date();
      await run(now1);
      const f0 = now1.getTime() - POLL_OVERLAP_MS;
      // the first day reads in full; from the second slice on the platform has more than a run reads
      // (a next page carries no window of its own, so once a later slice has begun every answer stays endless)
      let late = false;
      pack.stub({
        leads: (s) => {
          if (pack.windowOf(s).from.getTime() > f0) late = true;
          return late ? pack.endlessLeads(s) : pack.defaultLeads(s);
        },
      });
      const out = await run(new Date(now1.getTime() + 3 * DAY));
      expect(out.note).toBe(`truncated:${units}`);
      expect(await cursor()).toEqual(new Date(f0 + DAY));
    });

    it('a first run never reaches back before the connection existed', async () => {
      const created = (
        await raw.query<{ created_at: Date }>('select created_at from integrations where id = $1', [
          integrationId,
        ])
      ).rows[0]?.created_at as Date;
      await run(new Date(created.getTime() + 60 * MIN));
      for (const s of leadCalls()) expect(pack.windowOf(s).from).toEqual(created);
    });

    it('when the platform is down the run throws, and the cursor stays where it was', async () => {
      const now1 = new Date();
      await run(now1);
      pack.stub({ leads: () => pack.fail.down() });
      await expect(run(new Date(now1.getTime() + 15 * MIN))).rejects.toMatchObject({
        kind: 'unavailable',
      });
      expect(await cursor()).toEqual(now1);
      pack.stub({ leads: () => pack.fail.rateLimit() });
      await expect(run(new Date(now1.getTime() + 30 * MIN))).rejects.toMatchObject({
        kind: 'rate_limit',
      });
      expect(await cursor()).toEqual(now1);
    });

    it.runIf(pack.platform === 'snapchat')(
      'one form that fails for a moment does not stop the others; the run still throws and the cursor stays',
      async () => {
        let n = 0;
        pack.stub({ leads: (s) => (++n === 1 ? pack.fail.down() : pack.defaultLeads(s)) });
        await expect(run()).rejects.toMatchObject({ kind: 'unavailable' });
        expect(leadCalls()).toHaveLength(2);
        expect(await leadIds()).toHaveLength(1);
        expect(await cursor()).toBeNull();
        // the next run reads everything again and finds the rest
        pack.stub();
        expect(await run()).toEqual({ ingested: 2, note: null });
        expect(await leadIds()).toHaveLength(3);
      },
    );

    it('a retired API version marks the card broken and stops; it is not polled again until reconnected', async () => {
      pack.stub({
        leads: () =>
          new Response(JSON.stringify({ code: 'NONEXISTENT_VERSION', message: 'gone' }), {
            status: 426,
          }),
      });
      const out = await run();
      expect(out.note).toBe('linkedin_version:1');
      expect(await row()).toMatchObject({ status: 'broken', note: 'linkedin_version' });
      expect(await cursor()).toBeNull();
      pack.stub();
      expect(await run()).toEqual({ ingested: 0, note: 'not_connected' });
      expect(pack.seen()).toHaveLength(0);
    });

    it('a refused token marks the connection broken (Reconnect) and stops; it is not polled again until reconnected', async () => {
      pack.stub({ leads: () => pack.fail.auth() });
      const out = await run();
      expect(out.note).toBe(`${pack.platform}_access:1`);
      expect(await row()).toMatchObject({ status: 'broken', note: `${pack.platform}_access` });
      expect(await cursor()).toBeNull();
      pack.stub();
      expect(await run()).toEqual({ ingested: 0, note: 'not_connected' });
      expect(pack.seen()).toHaveLength(0);
    });

    it('a missing permission is counted and the connection stays as it is; the cursor does not move, so the gap is read once it is allowed again', async () => {
      const now1 = new Date();
      await run(now1);
      pack.stub({ leads: () => pack.fail.permission() });
      expect(await run(new Date(now1.getTime() + 15 * MIN))).toEqual({
        ingested: 0,
        note: `leads_permission:${units}`,
      });
      expect((await row())?.status).toBe('connected');
      expect(await cursor()).toEqual(now1);
      // allowed again a day later: the window starts where the last complete run ended
      pack.stub();
      const now3 = new Date(now1.getTime() + DAY);
      await run(now3);
      expect(spans().from).toEqual(new Date(now1.getTime() - POLL_OVERLAP_MS));
      expect(spans().to).toEqual(now3);
      expect(await cursor()).toEqual(now3);
    });

    it('does nothing for a connection that is awaiting, broken, not connected, or not this platform', async () => {
      for (const [status, mode] of [
        ['connected', 'awaiting'],
        ['broken', 'fixture'],
        ['not_connected', 'fixture'],
      ] as const) {
        await raw.query('update integrations set status = $2, mode = $3 where id = $1', [
          integrationId,
          status,
          mode,
        ]);
        pack.stub();
        expect(await run()).toEqual({ ingested: 0, note: 'not_connected' });
        expect(pack.seen()).toHaveLength(0);
      }
      const other = await raw.query<{ id: string }>(
        `select id from integrations where project_id = $1 and platform <> $2 limit 1`,
        [project(), pack.platform],
      );
      expect(await poll(project(), other.rows[0]?.id as string, polledCfg, sink.log)).toEqual({
        ingested: 0,
        note: 'not_connected',
      });
    });

    it('a worker without the keyring does nothing', async () => {
      expect(await poll(project(), integrationId, { ...polledCfg, ring: null }, sink.log)).toEqual({
        ingested: 0,
        note: 'not_configured',
      });
    });

    it('lead.poll runs it through the registry; lead.poll.sweep queues it, keyed by the integration, and not while awaiting', async () => {
      const out = await runPoll({ integrationId, projectId: project() }, polledCfg, sink.log);
      expect(out.ingested).toBe(3);

      const calls: { name: string; data: unknown; opts: unknown }[] = [];
      const send = (async (name: string, data: unknown, opts: unknown) => {
        calls.push({ name, data, opts });
        return 'job';
      }) as unknown as typeof Enqueue;
      await sweepPolls(send);
      const mine = calls.filter(
        (c) => (c.data as { integrationId?: string }).integrationId === integrationId,
      );
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        name: 'lead.poll',
        data: { integrationId, projectId: project() },
        opts: { singletonKey: integrationId },
      });

      await raw.query(`update integrations set mode = 'awaiting' where id = $1`, [integrationId]);
      calls.length = 0;
      await sweepPolls(send);
      expect(
        calls.filter((c) => (c.data as { integrationId?: string }).integrationId === integrationId),
      ).toHaveLength(0);
    });

    it.runIf(pack.platform === 'snapchat')(
      'renews the 30-minute access token before the call, re-seals it, and does not renew twice',
      async () => {
        const later = new Date(Date.now() + 2 * 3_600_000);
        await run(later);
        const calls = pack.seen().map((s) => s.call);
        expect(calls.indexOf('refresh')).toBeGreaterThanOrEqual(0);
        expect(calls.indexOf('refresh')).toBeLessThan(calls.indexOf('leads'));
        for (const s of leadCalls()) {
          expect(s.headers.get('authorization')).toBe(`Bearer ${pack.secrets[2]}`);
        }
        const stored = await withSystem(project(), (tx) =>
          getToken(tx, polledCfg.ring as NonNullable<typeof polledCfg.ring>, {
            projectId: project(),
            integrationId,
            accountRef: OAUTH_REF,
          }),
        );
        const secret = openSecret(stored?.value as string);
        expect(secret).toMatchObject({ token: pack.secrets[2], refresh: pack.secrets[1] });
        expect(secret.accessExpiresAt).toBeGreaterThan(later.getTime());
        pack.stub();
        await run(later);
        expect(pack.seen().map((s) => s.call)).not.toContain('refresh');
      },
    );

    it.runIf(pack.platform === 'snapchat')(
      'a refused refresh token means Reconnect: broken, nothing polled',
      async () => {
        const later = new Date(Date.now() + 2 * 3_600_000);
        pack.stub({ refresh: () => pack.fail.auth() });
        const out = await run(later);
        expect(out.note).toBe('snapchat_access:1');
        expect(await row()).toMatchObject({ status: 'broken', note: 'snapchat_access' });
        expect(leadCalls()).toHaveLength(0);
      },
    );

    it.runIf(pack.platform === 'snapchat')(
      'a renewal that is refused because another run already renewed the token uses what that run stored, and is not broken',
      async () => {
        const later = new Date(Date.now() + 2 * 3_600_000);
        // While this run's renewal is on its way, another run renews first and stores a rotated refresh token; the platform
        // then refuses this run's (now spent) refresh token.
        pack.stub({
          refresh: async () => {
            await withSystem(project(), async (tx) => {
              const ring = polledCfg.ring as NonNullable<typeof polledCfg.ring>;
              const ref = { projectId: project(), integrationId, accountRef: OAUTH_REF };
              const stored = await getToken(tx, ring, ref);
              await putToken(tx, ring, {
                ...ref,
                value: sealSecret({
                  ...openSecret(stored?.value as string),
                  token: pack.secrets[2] as string,
                  refresh: 'SCFIXTURErotated0123456789',
                  accessExpiresAt: later.getTime() + 1_800_000,
                }),
                expiresAt: null,
              });
            });
            return pack.fail.auth();
          },
        });
        const out = await run(later);
        expect(out.note).toBeNull();
        expect(await row()).toMatchObject({ status: 'connected', note: null });
        for (const s of leadCalls()) {
          expect(s.headers.get('authorization')).toBe(`Bearer ${pack.secrets[2]}`);
        }
        expect(pack.seen().filter((x) => x.call === 'refresh')).toHaveLength(1);
      },
    );

    it.runIf(pack.platform === 'snapchat')(
      'a renewal the platform refuses for any other reason (permission, a plain refusal) means Reconnect, shown on the card, not a job that fails forever',
      async () => {
        const later = new Date(Date.now() + 2 * 3_600_000);
        for (const answer of [pack.fail.permission, pack.fail.auth]) {
          await raw.query(
            `update integrations set status = 'connected', note = null where id = $1`,
            [integrationId],
          );
          await resetSecret();
          pack.stub({ refresh: () => answer() });
          const out = await run(later);
          expect(out.note).toBe('snapchat_access:1');
          expect(await row()).toMatchObject({ status: 'broken', note: 'snapchat_access' });
        }
        // the platform being down is still a retry, never a broken card
        await raw.query(`update integrations set status = 'connected', note = null where id = $1`, [
          integrationId,
        ]);
        await resetSecret();
        pack.stub({ refresh: () => pack.fail.down() });
        await expect(run(later)).rejects.toMatchObject({ kind: 'unavailable' });
        expect((await row())?.status).toBe('connected');
      },
    );

    it('nothing a poll logs carries a token, a name, a phone number or an email', async () => {
      pack.stub({ leads: () => pack.fail.permission() });
      await run();
      pack.stub({ leads: () => pack.fail.auth() });
      await run();
      const text = sink.lines.join('\n');
      for (const secret of [...pack.secrets, 'Layla', 'Omar', '@example.test', '+9715']) {
        expect(text).not.toContain(secret);
      }
    });

    it('with no form connected there is nothing to read: the cursor stays so a later form still gets the window behind it', async () => {
      const keep = await raw.query(
        `select project_id, integration_id, external_form_id, name, mapping from lead_forms where integration_id = $1`,
        [integrationId],
      );
      await raw.query('delete from lead_forms where integration_id = $1', [integrationId]);
      expect(await run()).toEqual({ ingested: 0, note: 'no_forms' });
      expect(await cursor()).toBeNull();
      expect(pack.seen()).toHaveLength(0);
      for (const f of keep.rows) {
        await raw.query(
          `insert into lead_forms (project_id, integration_id, external_form_id, name, mapping) values ($1, $2, $3, $4, $5)`,
          [f.project_id, f.integration_id, f.external_form_id, f.name, f.mapping],
        );
      }
    });
  },
);
