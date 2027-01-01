import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { TEST_ENC_KEY } from '../../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../../db/index.ts';
import { parseKeyring } from '../../../lib/crypto/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { makeWebhookProcess } from '../../../worker/jobs/webhook-process.ts';
import { leads } from '../../leads/schema.ts';
import { webhookEvents } from '../../webhooks/schema.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { runPoll, sweepPolls } from '../hub/poll.ts';
import { isTransient, PATHS, setTiktokFetch, TiktokError } from './api.ts';
import { tiktokAdapter } from './index.ts';
import { receivedAtOf, tiktokPoll, tiktokProcessEvent } from './process.ts';
import { tiktokCallback, tiktokSaveChoices, tiktokStart } from './service.ts';

// F9a T6: TikTok leads from the webhook and the poll on docs-shape fixtures. Replays are idempotent; transient trouble
// retries, a refused token marks the connection broken, a gone lead is skipped. Real database and RLS; network stubbed.
const dir = join(import.meta.dirname, '../../../../tests/fixtures/tiktok');
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const csv = (body: string) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/csv' } });
/** A download file in the documented column layout. `at` is the lead's created_time. */
const leadFile = (
  rows: { id: string; at: Date; name?: string; email?: string; phone?: string }[],
) => {
  const header =
    'lead id,created_time,ad_id,ad_name,adgroup_id,adgroup_name,campaign_id,campaign_name,form_id,form_name,Full name,Email,Phone number';
  const stamp = (at: Date) => `${at.toISOString().slice(0, 19).replace('T', ' ')}(UTC+00:00)`;
  const line = (r: { id: string; at: Date; name?: string; email?: string; phone?: string }) =>
    `${r.id},${stamp(r.at)},7500000000000000001,,0,,7400000000000000001,Botox Nov,${FORM},Botox,${r.name ?? 'Layla Mansour'},${r.email ?? 'layla@example.test'},${r.phone ?? '+971501112233'}`;
  return [header, ...rows.map(line)].join('\n');
};
const freshFile = () =>
  leadFile([
    { id: LEAD1, at: new Date(Date.now() - 60_000) },
    {
      id: LEAD2,
      at: new Date(Date.now() - 60_000),
      name: 'Test Lead',
      email: 'test@example.test',
      phone: '+971500000000',
    },
  ]);

const ADV = '7100000000000000001';
const FORM = '7200000000000000001';
const LEAD1 = '7300000000000000001';
const LEAD2 = '7300000000000000002';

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
let session: ResolvedSession;
let integrationId = '';
const warnings: string[] = [];
const log = {
  warn: (o: Record<string, unknown>, m: string) => void warnings.push(JSON.stringify([o, m])),
};
const project = () => w.a.projectId;

type Answers = Partial<Record<string, () => Response>>;
type Seen = { method: string; path: string; query: URLSearchParams; body: string | null };
let seen: Seen[] = [];
/** Answers by `METHOD path`; the defaults are the happy path. */
function stub(over: Answers = {}) {
  seen = [];
  setTiktokFetch(async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace('/open_api/v1.3/', '');
    const method = init.method ?? 'GET';
    seen.push({
      method,
      path,
      query: u.searchParams,
      body: typeof init.body === 'string' ? init.body : null,
    });
    const hit = over[`${method} ${path}`];
    if (hit) return hit();
    if (path === PATHS.token) return json(200, fixture('oauth-token'));
    if (path === PATHS.advertisers) return json(200, fixture('advertisers'));
    if (path === PATHS.forms) return json(200, fixture('pages'));
    if (path === PATHS.fields) return json(200, fixture('page-fields'));
    if (path === PATHS.subscribe) return json(200, fixture('subscribe'));
    if (path === PATHS.leadGet) {
      const id = u.searchParams.get('lead_id');
      const lead = fixture<{ data: { lead: Record<string, unknown> } }>('lead');
      lead.data.lead.lead_id = id;
      if (id === LEAD2) lead.data.lead.is_test = true;
      return json(200, lead);
    }
    if (path === PATHS.leadTask && method === 'POST') {
      const body =
        typeof init.body === 'string' ? (JSON.parse(init.body) as { task_id?: unknown }) : {};
      return typeof body.task_id === 'string'
        ? json(200, fixture('lead-task-status'))
        : json(200, fixture('lead-task-create'));
    }
    if (path === PATHS.leadTaskDownload) return csv(freshFile());
    return json(404, {});
  });
}

const leadsOf = (externalId: string) =>
  withSystem(project(), (tx) =>
    tx
      .select()
      .from(leads)
      .where(and(eq(leads.projectId, project()), eq(leads.externalId, externalId))),
  );
const allTiktokLeads = async () =>
  (await raw.query(`select 1 from leads where project_id = $1 and source = 'tiktok'`, [project()]))
    .rowCount;
const row = async () =>
  (
    await raw.query<{
      status: string;
      note: string | null;
      last_data_at: Date | null;
      created_at: Date;
    }>('select status, note, last_data_at, created_at from integrations where id = $1', [
      integrationId,
    ])
  ).rows[0];
const reset = () =>
  raw.query(`update integrations set status = 'connected', note = null where id = $1`, [
    integrationId,
  ]);
const wipeLeads = () =>
  raw.query(`delete from leads where project_id = $1 and source = 'tiktok'`, [project()]);
const event = (payload: unknown, projectId: string | null = null) => ({
  id: randomUUID(),
  payload,
  projectId,
});
const hook = (over: Record<string, unknown> = {}) => ({
  ...fixture<object>('webhook-lead'),
  ...over,
});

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
  // Connect client A the real way: sign in, choose the advertiser, choose the form (default mapping from the fields).
  stub();
  const started = await tiktokStart(session, project(), cfg);
  integrationId = started.integrationId;
  const state = new URL(started.oauthUrl).searchParams.get('state') as string;
  expect((await tiktokCallback(cfg, session, { code: 'C', state }, log)).connected).toBe(true);
  await tiktokSaveChoices(session, project(), [ADV], cfg);
  await tiktokSaveChoices(session, project(), [FORM], cfg);
  // Older than the 48-hour window, so a lead from the last minute is inside it.
  await raw.query(`update integrations set created_at = $2 where id = $1`, [
    integrationId,
    new Date(Date.now() - 30 * 86_400_000),
  ]);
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

describe('F9a TikTok: webhook delivery', () => {
  it('re-reads the lead and ingests it: source, form, mapped contact, campaign, ad, last data', async () => {
    stub();
    const out = await tiktokProcessEvent(event(hook()), cfg, log);
    expect(out).toEqual({ note: null });
    expect(seen.map((s) => s.path)).toContain(PATHS.leadGet); // D9: never trusts lead content from the body
    const [lead] = await leadsOf(LEAD1);
    expect(lead).toMatchObject({
      source: 'tiktok',
      formId: `tiktok:${FORM}`,
      campaign: 'Botox Nov',
      isTest: false,
    });
    expect(lead?.attribution).toMatchObject({ adId: '7500000000000000001' });
    const contact = await raw.query('select name, phone_e164, email from contacts where id = $1', [
      lead?.contactId,
    ]);
    expect(contact.rows[0]).toEqual({
      name: 'Layla Mansour',
      phone_e164: '+971501112233',
      email: 'layla@example.test',
    });
    expect((await row())?.last_data_at).not.toBeNull();
  });

  it('the same delivery twice is one lead', async () => {
    stub();
    await tiktokProcessEvent(event(hook()), cfg, log);
    await tiktokProcessEvent(event(hook()), cfg, log);
    expect(await leadsOf(LEAD1)).toHaveLength(1);
  });

  it('the body only names the lead: content in a forged body never lands', async () => {
    stub();
    await wipeLeads();
    const forged = hook({
      fields: [{ field_name: 'Full name', field_type: 'name', value: 'FORGED NAME' }],
      name: 'FORGED NAME',
    });
    await tiktokProcessEvent(event(forged), cfg, log);
    const [lead] = await leadsOf(LEAD1);
    const contact = await raw.query('select name from contacts where id = $1', [lead?.contactId]);
    expect(contact.rows[0]?.name).toBe('Layla Mansour');
  });

  it('a batch delivery ingests each lead; one flagged as a test lead is is_test', async () => {
    stub();
    await wipeLeads();
    const batch = fixture('webhook-lead-batch');
    expect(await tiktokProcessEvent(event(batch), cfg, log)).toEqual({ note: null });
    expect(await leadsOf(LEAD1)).toHaveLength(1);
    expect((await leadsOf(LEAD2))[0]?.isTest).toBe(true);
  });

  it('a form nobody connected is skipped as unrouted; a body with no form as no_form; nothing is fetched or stored', async () => {
    stub();
    await wipeLeads();
    expect(await tiktokProcessEvent(event(hook({ page_id: '999' })), cfg, log)).toEqual({
      note: 'unrouted:1',
    });
    expect(
      await tiktokProcessEvent(event({ lead_id: LEAD1, advertiser_id: ADV }), cfg, log),
    ).toEqual({ note: 'no_form:1' });
    expect(seen.some((s) => s.path === PATHS.leadGet)).toBe(false);
    expect(await allTiktokLeads()).toBe(0);
  });

  it('a signed body of a shape we do not know is closed with a note, not retried', async () => {
    stub();
    expect(await tiktokProcessEvent(event({ hello: 'world' }), cfg, log)).toEqual({
      note: 'bad_envelope',
    });
  });

  it('TikTok trouble (5xx, rate limit) throws so the queue retries: a lead is never lost', async () => {
    stub({ [`GET ${PATHS.leadGet}`]: () => json(503, {}) });
    await expect(tiktokProcessEvent(event(hook()), cfg, log)).rejects.toThrow();
    stub({ [`GET ${PATHS.leadGet}`]: () => json(200, fixture('error-rate-limit')) });
    await expect(tiktokProcessEvent(event(hook()), cfg, log)).rejects.toThrow();
  });

  it('answers in the webhook body never become a lead when the lead read is refused', async () => {
    stub({ [`GET ${PATHS.leadGet}`]: () => json(200, { code: 40007, message: 'gone' }) });
    await wipeLeads();
    const out = await tiktokProcessEvent(
      event({
        object: 1,
        entry: [
          {
            id: LEAD1,
            page_id: FORM,
            campaign_name: 'Botox Nov',
            changes: [
              { field: 'Full name', value: 'FORGED NAME' },
              { field: 'Email', value: 'forged@example.test' },
              { field: 'Phone number', value: '+971500000001' },
            ],
          },
        ],
      }),
      cfg,
      log,
    );
    expect(out).toEqual({ note: 'lead_gone:1' });
    expect(await allTiktokLeads()).toBe(0);
  });

  it('a refused lead read (40007) with answers in the body creates no lead', async () => {
    stub({ [`GET ${PATHS.leadGet}`]: () => json(200, { code: 40007, message: 'gone' }) });
    await wipeLeads();
    const out = await tiktokProcessEvent(
      event({
        object: 1,
        entry: [
          {
            id: LEAD1,
            page_id: FORM,
            changes: [{ field: 'Full name', value: 'FORGED NAME' }],
          },
        ],
      }),
      cfg,
      log,
    );
    expect(out).toEqual({ note: 'lead_gone:1' });
    expect(await allTiktokLeads()).toBe(0);
  });

  it('a lead that is gone is skipped as lead_gone; a missing permission as leads_permission', async () => {
    stub({ [`GET ${PATHS.leadGet}`]: () => json(200, { code: 40007, message: 'gone' }) });
    expect(await tiktokProcessEvent(event(hook()), cfg, log)).toEqual({ note: 'lead_gone:1' });
    stub({ [`GET ${PATHS.leadGet}`]: () => json(200, fixture('error-permission')) });
    expect(await tiktokProcessEvent(event(hook()), cfg, log)).toEqual({
      note: 'leads_permission:1',
    });
  });

  it('a refused token marks the connection broken (Reconnect) and skips the lead', async () => {
    stub({ [`GET ${PATHS.leadGet}`]: () => json(200, fixture('error-token')) });
    expect(await tiktokProcessEvent(event(hook()), cfg, log)).toEqual({ note: 'tiktok_access:1' });
    expect(await row()).toMatchObject({ status: 'broken', note: 'tiktok_access' });
    await reset();
  });

  it('one bad item does not hold back the others in the same delivery', async () => {
    stub({
      [`GET ${PATHS.leadGet}`]: (() => {
        let n = 0;
        return () => {
          n += 1;
          return n === 1 ? json(200, { code: 40007 }) : json(200, fixture('lead'));
        };
      })(),
    });
    await wipeLeads();
    const out = await tiktokProcessEvent(event(fixture('webhook-lead-batch')), cfg, log);
    expect(out).toEqual({ note: 'lead_gone:1' });
    expect(await allTiktokLeads()).toBe(1);
  });

  it('is routed through the dispatcher: the row is marked processed with its note, and a throw leaves it for the retry', async () => {
    stub();
    const ok = new Map([
      ['tiktok', (e: Parameters<typeof tiktokProcessEvent>[0]) => tiktokProcessEvent(e, cfg, log)],
    ]);
    const run = makeWebhookProcess(ok);
    const stored = (payload: unknown) =>
      withSystem(null, async (tx) => {
        const [r] = await tx
          .insert(webhookEvents)
          .values({ provider: 'tiktok', externalId: `sha256:${randomUUID()}`, payload })
          .returning({ id: webhookEvents.id });
        return r?.id as string;
      });
    const state = (id: string) =>
      withSystem(null, async (tx) => {
        const [r] = await tx.select().from(webhookEvents).where(eq(webhookEvents.id, id));
        return r;
      });
    const id = await stored(hook({ page_id: '999' }));
    await run({ webhookEventId: id }, { id: 'j', retryCount: 0 });
    expect(await state(id)).toMatchObject({ error: 'unrouted:1' });
    expect((await state(id))?.processedAt).not.toBeNull();

    stub({ [`GET ${PATHS.leadGet}`]: () => json(503, {}) });
    const id2 = await stored(hook());
    await expect(run({ webhookEventId: id2 }, { id: 'j', retryCount: 0 })).rejects.toThrow();
    expect((await state(id2))?.processedAt).toBeNull();
  });
});

describe('F9a TikTok: poll', () => {
  it('downloads through the export task and ingests each lead (the CSV sample has no is_test)', async () => {
    stub();
    await wipeLeads();
    const out = await tiktokPoll(project(), integrationId, cfg, log);
    expect(out).toEqual({ ingested: 2, note: null });
    expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      `POST ${PATHS.leadTask}`,
      `POST ${PATHS.leadTask}`,
      `GET ${PATHS.leadTaskDownload}`,
    ]);
    expect((await leadsOf(LEAD1))[0]).toMatchObject({
      source: 'tiktok',
      isTest: false,
      campaign: 'Botox Nov',
    });
    expect((await leadsOf(LEAD2))[0]?.isTest).toBe(false);
    const [lead] = await leadsOf(LEAD1);
    const contact = await raw.query('select name from contacts where id = $1', [lead?.contactId]);
    expect(contact.rows[0]?.name).toBe('Layla Mansour');
  });

  it('polling again is idempotent: nothing new, still one lead each', async () => {
    stub();
    expect(await tiktokPoll(project(), integrationId, cfg, log)).toEqual({
      ingested: 0,
      note: null,
    });
    expect(await allTiktokLeads()).toBe(2);
  });

  it('the hub’s "last lead" time moves for a new lead and not for one the poll sees again', async () => {
    stub();
    const old = new Date('2026-11-01T08:00:00.000Z');
    await raw.query('update integrations set last_data_at = $2 where id = $1', [
      integrationId,
      old,
    ]);
    await tiktokPoll(project(), integrationId, cfg, log); // the same two leads again
    expect((await row())?.last_data_at).toEqual(old);
    await tiktokProcessEvent(event(hook()), cfg, log); // and the same lead by webhook
    expect((await row())?.last_data_at).toEqual(old);
    // a lead that is NEW does move it
    await raw.query(
      `delete from leads where project_id = $1 and source = 'tiktok' and external_id = $2`,
      [project(), LEAD2],
    );
    await tiktokPoll(project(), integrationId, cfg, log);
    expect((await row())?.last_data_at?.getTime()).toBeGreaterThan(old.getTime());
  });

  it('a webhook for a lead the poll already has, and a poll for a lead the webhook has, are one lead', async () => {
    stub();
    await tiktokProcessEvent(event(hook()), cfg, log);
    expect(await leadsOf(LEAD1)).toHaveLength(1);
    await wipeLeads();
    await tiktokProcessEvent(event(hook()), cfg, log);
    await tiktokPoll(project(), integrationId, cfg, log);
    expect(await leadsOf(LEAD1)).toHaveLength(1);
    expect(await allTiktokLeads()).toBe(2);
  });

  it('keeps leads from the last 48 hours and not before the connection; the task has no time filter', async () => {
    const now = new Date();
    await raw.query(`update integrations set created_at = $2 where id = $1`, [
      integrationId,
      new Date(now.getTime() - 3_600_000),
    ]);
    stub({
      [`GET ${PATHS.leadTaskDownload}`]: () =>
        csv(
          leadFile([
            { id: LEAD1, at: new Date(now.getTime() - 30 * 60_000) },
            { id: LEAD2, at: new Date(now.getTime() - 2 * 3_600_000) },
          ]),
        ),
    });
    await wipeLeads();
    expect(await tiktokPoll(project(), integrationId, cfg, log, now)).toEqual({
      ingested: 1,
      note: null,
    });
    expect(await leadsOf(LEAD1)).toHaveLength(1);
    expect(await leadsOf(LEAD2)).toHaveLength(0);
    const body = JSON.parse(seen.find((s) => s.method === 'POST')?.body ?? '{}');
    expect(body).toEqual({ advertiser_id: ADV, page_id: FORM });

    const later = new Date(now.getTime() + 10 * 86_400_000);
    await raw.query(`update integrations set created_at = $2 where id = $1`, [
      integrationId,
      new Date(later.getTime() - 30 * 86_400_000),
    ]);
    stub({
      [`GET ${PATHS.leadTaskDownload}`]: () =>
        csv(
          leadFile([
            { id: LEAD1, at: new Date(later.getTime() - 3_600_000) },
            { id: LEAD2, at: new Date(later.getTime() - 49 * 3_600_000) },
          ]),
        ),
    });
    await wipeLeads();
    expect(await tiktokPoll(project(), integrationId, cfg, log, later)).toEqual({
      ingested: 1,
      note: null,
    });
    expect(await leadsOf(LEAD1)).toHaveLength(1);
    expect(await leadsOf(LEAD2)).toHaveLength(0);
    await raw.query(`update integrations set created_at = $2 where id = $1`, [
      integrationId,
      new Date(Date.now() - 30 * 86_400_000),
    ]);
  });

  it('TikTok down, or an export that never finishes, throws so the job is retried', async () => {
    stub({ [`POST ${PATHS.leadTask}`]: () => json(503, {}) });
    await expect(tiktokPoll(project(), integrationId, cfg, log)).rejects.toThrow();
  });

  it('a refused token marks the connection broken and stops', async () => {
    stub({ [`POST ${PATHS.leadTask}`]: () => json(200, fixture('error-token')) });
    expect(await tiktokPoll(project(), integrationId, cfg, log)).toEqual({
      ingested: 0,
      note: 'tiktok_access:1',
    });
    expect(await row()).toMatchObject({ status: 'broken', note: 'tiktok_access' });
    // a broken connection is not polled again until it is reconnected
    stub();
    expect(await tiktokPoll(project(), integrationId, cfg, log)).toEqual({
      ingested: 0,
      note: 'not_connected',
    });
    expect(seen).toHaveLength(0);
    await reset();
  });

  it('a missing permission is counted and skipped; the rest still run', async () => {
    stub({ [`POST ${PATHS.leadTask}`]: () => json(200, fixture('error-permission')) });
    expect(await tiktokPoll(project(), integrationId, cfg, log)).toEqual({
      ingested: 0,
      note: 'leads_permission:1',
    });
    expect((await row())?.status).toBe('connected');
  });

  it('does nothing for an integration that is not connected, awaiting, or not TikTok', async () => {
    stub();
    const other = await raw.query<{ id: string }>(
      `select id from integrations where project_id = $1 and platform <> 'tiktok' limit 1`,
      [project()],
    );
    expect(await tiktokPoll(project(), other.rows[0]?.id ?? randomUUID(), cfg, log)).toEqual({
      ingested: 0,
      note: 'not_connected',
    });
    expect(seen).toHaveLength(0);
  });
});

describe('F9a lead.poll and lead.poll.sweep', () => {
  it('the sweep queues one poll per connected polling integration, keyed by the integration so runs never overlap', async () => {
    const calls: { name: string; data: unknown; opts: unknown }[] = [];
    const recorder = (async (name: string, data: unknown, opts: unknown) => {
      calls.push({ name, data, opts });
      return 'job';
    }) as never;
    const first = await sweepPolls(recorder);
    const second = await sweepPolls(recorder);
    expect(first.enqueued).toBeGreaterThanOrEqual(1);
    const mine = calls.filter(
      (c) => (c.data as { integrationId: string }).integrationId === integrationId,
    );
    expect(mine).toHaveLength(2); // one per sweep
    for (const c of mine) {
      expect(c.name).toBe('lead.poll');
      expect(c.data).toEqual({ integrationId, projectId: project() });
      expect(c.opts).toEqual({ singletonKey: integrationId, singletonSeconds: 600 });
    }
    expect(second.failed).toBe(0);
  });

  it('skips a connection that is not connected or is awaiting; includes one that needs attention', async () => {
    const asked = async () => {
      const ids: string[] = [];
      await sweepPolls((async (_n: string, d: { integrationId: string }) => {
        ids.push(d.integrationId);
        return 'job';
      }) as never);
      return ids.includes(integrationId);
    };
    await raw.query(`update integrations set status = 'not_connected' where id = $1`, [
      integrationId,
    ]);
    expect(await asked()).toBe(false);
    await raw.query(`update integrations set status = 'broken' where id = $1`, [integrationId]);
    expect(await asked()).toBe(false);
    await raw.query(`update integrations set status = 'needs_attention' where id = $1`, [
      integrationId,
    ]);
    expect(await asked()).toBe(true);
    await raw.query(
      `update integrations set status = 'connected', mode = 'awaiting' where id = $1`,
      [integrationId],
    );
    expect(await asked()).toBe(false);
    await raw.query(
      `update integrations set status = 'connected', mode = 'fixture' where id = $1`,
      [integrationId],
    );
    expect(await asked()).toBe(true);
  });

  it('one failed send does not stop the others, and is counted', async () => {
    let n = 0;
    const flaky = (async () => {
      n += 1;
      if (n === 1) throw new Error('queue down');
      return 'job';
    }) as never;
    const out = await sweepPolls(flaky);
    expect(out.failed).toBe(1);
  });

  it('lead.poll polls the integration through its adapter', async () => {
    stub();
    await wipeLeads();
    expect(tiktokAdapter.poll).toBeDefined();
    const out = await runPoll({ integrationId, projectId: project() }, cfg, log);
    expect(out).toEqual({ ingested: 2, note: null });
  });

  it('an unclosed quote ingests nothing and the error is retryable', async () => {
    stub({
      [`GET ${PATHS.leadTaskDownload}`]: () =>
        csv('lead id,created_time\n7300000000000000001,2026-12-01 12:00:00(UTC+00:00),"Dubai'),
    });
    await wipeLeads();
    const err = await tiktokPoll(project(), integrationId, cfg, log).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(TiktokError);
    expect((err as TiktokError).kind).toBe('unavailable');
    expect(isTransient(err)).toBe(true);
    expect(await allTiktokLeads()).toBe(0);
  });

  it('drops a short or long row and still ingests the good rows around it', async () => {
    const at = new Date(Date.now() - 60_000);
    const stamp = `${at.toISOString().slice(0, 19).replace('T', ' ')}(UTC+00:00)`;
    const header =
      'lead id,created_time,ad_id,ad_name,adgroup_id,adgroup_name,campaign_id,campaign_name,form_id,form_name,Full name,Email,Phone number';
    const good = (id: string, name: string, email: string, phone: string) =>
      `${id},${stamp},7500000000000000001,,0,,7400000000000000001,Botox Nov,${FORM},Botox,${name},${email},${phone}`;
    const tooMany = `7300000000000000091,${stamp},7500000000000000001,,0,,7400000000000000001,Botox Nov,${FORM},Botox,Dubai, UAE,a@example.test,+971501110000`;
    const tooFew = `7300000000000000094,${stamp},7500000000000000001`;
    stub({
      [`GET ${PATHS.leadTaskDownload}`]: () =>
        csv(
          [
            header,
            good('7300000000000000092', 'First Good', 'first.good@example.test', '+971501110001'),
            tooMany,
            tooFew,
            good('7300000000000000093', 'Second Good', 'second.good@example.test', '+971501110002'),
          ].join('\n'),
        ),
    });
    await wipeLeads();
    const out = await tiktokPoll(project(), integrationId, cfg, log);
    expect(out).toEqual({ ingested: 2, note: 'bad_row:2' });
    expect(await leadsOf('7300000000000000092')).toHaveLength(1);
    expect(await leadsOf('7300000000000000093')).toHaveLength(1);
    expect(await leadsOf('7300000000000000091')).toHaveLength(0);
    expect(await leadsOf('7300000000000000094')).toHaveLength(0);
  });

  it.each([
    ['nothing else on the card', null],
    ['a quiet card, which must not hide it (R20 S3)', 'no_leads_14_days'],
  ])('a zip on one form is skipped and the next form still ingests: %s', async (_label, held) => {
    if (held) {
      await raw.query(
        `update integrations set status = 'needs_attention', note = $2 where id = $1`,
        [integrationId, held],
      );
    }
    const formB = '7200000000000000099';
    await raw.query(
      `insert into lead_forms (project_id, integration_id, external_form_id, name, mapping)
       values ($1, $2, $3, 'Oversized form', '{}')`,
      [project(), integrationId, `tiktok:${formB}`],
    );
    try {
      stub({
        [`POST ${PATHS.leadTask}`]: () => {
          const body = JSON.parse(seen.at(-1)?.body ?? '{}') as {
            page_id?: string;
            task_id?: string;
          };
          if (typeof body.task_id === 'string') {
            if (body.page_id === formB) {
              return json(200, {
                code: 0,
                data: { status: 'SUCCEED', task_id: body.task_id, file_type: 'zip' },
              });
            }
            return json(200, fixture('lead-task-status'));
          }
          return json(200, fixture('lead-task-create'));
        },
        [`GET ${PATHS.leadTaskDownload}`]: () => csv(freshFile()),
      });
      await wipeLeads();
      const out = await tiktokPoll(project(), integrationId, cfg, log);
      expect(out.note).toContain('zip_skipped:1');
      expect(out.ingested).toBe(2);
      expect(await leadsOf(LEAD1)).toHaveLength(1);
      expect(seen.filter((s) => s.path === PATHS.leadTaskDownload)).toHaveLength(1);
      expect(await row()).toMatchObject({ status: 'needs_attention', note: 'zip_skipped' });

      await raw.query(`delete from lead_forms where external_form_id = $1`, [`tiktok:${formB}`]);
      stub();
      const again = await tiktokPoll(project(), integrationId, cfg, log);
      expect(again.note ?? '').not.toContain('zip_skipped');
      expect(await row()).toMatchObject({ status: 'connected', note: null });
    } finally {
      await raw.query(`delete from lead_forms where external_form_id = $1`, [`tiktok:${formB}`]);
      await reset();
    }
  });

  it('a poll for an integration that is gone is a quiet no-op', async () => {
    stub();
    expect(await runPoll({ integrationId: randomUUID(), projectId: project() }, cfg, log)).toEqual({
      ingested: 0,
      note: 'no_poll',
    });
  });
});

describe('F9a TikTok: times and secrets', () => {
  it('reads create_time as seconds, milliseconds or a date string (UTC when it has no zone); unreadable falls back to now', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    expect(receivedAtOf(1795860000, now)).toBe('2026-11-28T10:00:00.000Z');
    expect(receivedAtOf(1795860000000, now)).toBe('2026-11-28T10:00:00.000Z');
    expect(receivedAtOf('1795860000', now)).toBe('2026-11-28T10:00:00.000Z');
    expect(receivedAtOf('2026-11-28 10:00:00', now)).toBe('2026-11-28T10:00:00.000Z');
    expect(receivedAtOf('2020-06-24 12:18:11(UTC+00:00)', now)).toBe('2020-06-24T12:18:11.000Z');
    expect(receivedAtOf('2026-11-28T12:00:00+02:00', now)).toBe('2026-11-28T10:00:00.000Z');
    expect(receivedAtOf('nonsense', now)).toBe(now.toISOString());
    expect(receivedAtOf(null, now)).toBe(now.toISOString());
  });

  it('no log line from any of the above carries a name, a phone, an email, a token or a lead body', () => {
    const text = warnings.join('\n');
    for (const secret of [
      'Layla',
      '+971501112233',
      'layla@example.test',
      'TTFIXTURE',
      'tiktok-secret-for-tests',
      'FORGED',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
