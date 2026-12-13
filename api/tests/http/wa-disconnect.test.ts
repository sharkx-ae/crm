import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { memoryTransport, setEmailTransport } from '../../src/lib/email/index.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { processWebhookRow } from '../../src/modules/webhooks/process.ts';
import { webhookEvents } from '../../src/modules/webhooks/schema.ts';
import { setGraphFetch } from '../../src/modules/whatsapp/graph.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, internal, signInSuperAdmin } from '../helpers/http.ts';
import '../../src/worker/jobs/webhook-process.ts';
import { graphFixture, metaTestEnv, TEST_APP_ID } from '../helpers/whatsapp.ts';

// R4: disconnect one WhatsApp number. Chats stay. The WABA token and DELETE subscribed_apps run only for the last
// attached number of that WABA. A later message for that number is stored and closed unrouted.
const TOKEN = 'EAAFIXTUREbusinessTOKEN0123456789';
const mail = memoryTransport();
const raw = rawClient();
const enqueue = vi.fn(async () => 'job-1');
let app: FastifyInstance;
let w: World;
let staff: string;
const calls: string[] = [];

type Scenario = { waba: string; pnid: string; display: string };
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));
const fresh = (waba = `2${digits(14)}`): Scenario => ({
  waba,
  pnid: `3${digits(14)}`,
  display: `+1 555 ${digits(3)} ${digits(4)}`,
});

function stubGraph(sc: Scenario, unsubscribeStatus = 200) {
  setGraphFetch(async (url, init) => {
    const u = new URL(url);
    const key = `${init.method ?? 'GET'} ${u.pathname.replace(/\/v\d+\.0/, '').replace(sc.waba, ':waba')}`;
    calls.push(key);
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (key === 'POST /oauth/access_token') return reply(200, graphFixture('oauth-token'));
    if (key === 'GET /debug_token') {
      const body = graphFixture<{ data: Record<string, unknown> }>('debug-token');
      return reply(200, {
        data: {
          ...body.data,
          app_id: TEST_APP_ID,
          granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: [sc.waba] }],
          expires_at: 0,
        },
      });
    }
    if (key === 'GET /:waba/phone_numbers') {
      const body = graphFixture<{ data: Record<string, unknown>[] }>('phone-numbers-coex');
      return reply(200, {
        data: [
          {
            ...body.data[0],
            id: sc.pnid,
            display_phone_number: sc.display,
            verified_name: 'Front desk',
          },
        ],
      });
    }
    if (key === 'POST /:waba/subscribed_apps') return reply(200, graphFixture('subscribed-apps'));
    if (key === 'DELETE /:waba/subscribed_apps') {
      return reply(unsubscribeStatus, { success: unsubscribeStatus < 300 });
    }
    return reply(404, {});
  });
}

const connectBody = (sc: Scenario) => ({
  code: 'the-code',
  event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
  messagingAccountIds: [sc.waba],
  phoneNumberId: sc.pnid,
  isOnBizApp: true,
});

const connect = (projectId: string, sc: Scenario) =>
  app.inject({
    method: 'POST',
    url: `/projects/${projectId}/whatsapp/connect`,
    headers: asSession(staff),
    payload: connectBody(sc),
  });

const disconnect = (projectId: string, numberId?: string, token: string | null = staff) =>
  app.inject({
    method: 'POST',
    url: `/projects/${projectId}/integrations/whatsapp/disconnect`,
    headers: token ? asSession(token) : internal(),
    payload: { projectId, ...(numberId ? { numberId } : {}) },
  });

const n = async (sql: string, args: unknown[]) =>
  Number((await raw.query<{ n: string }>(sql, args)).rows[0]?.n ?? 0);

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  app = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  await app.ready();
  w = await seedWorld();
  staff = (await signInSuperAdmin(app, mail)).token;
});
afterEach(() => {
  calls.length = 0;
  setGraphFetch(undefined);
});
afterAll(async () => {
  await app.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('WhatsApp disconnect', () => {
  it('refuses a signed-out caller, a missing number id, and a number id on another platform', async () => {
    const anon = await disconnect(w.a.projectId, randomUUID(), null);
    expect(anon.statusCode).toBe(401);
    const missing = await disconnect(w.a.projectId);
    expect(missing.statusCode).toBe(422);
    expect(missing.json().error.code).toBe('VALIDATION');
    const google = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/integrations/google/disconnect`,
      headers: asSession(staff),
      payload: { projectId: w.a.projectId, numberId: randomUUID() },
    });
    expect(google.statusCode).toBe(422);
    expect(google.json().error.details.reason).toBe('number_id');
  });

  it('returns 404 for another client’s number and does not change it', async () => {
    const sc = fresh();
    stubGraph(sc);
    const created = await connect(w.b.projectId, sc);
    expect(created.statusCode, created.body).toBe(200);
    const numberId = created.json().numbers[0].id as string;
    const res = await disconnect(w.a.projectId, numberId);
    expect(res.statusCode).toBe(404);
    const row = (
      await raw.query<{ health: string }>('select health from wa_numbers where id = $1', [numberId])
    ).rows[0];
    expect(row?.health).toBe('connected');
  });

  it('keeps chats, unsubscribes once for the last number, and a sibling leaves the token', async () => {
    await raw.query(
      `update wa_numbers set health = 'not_connected', health_reason = 'disconnected_by_user' where id = $1`,
      [w.a.numberId],
    );
    const waba = `2${digits(14)}`;
    const first = fresh(waba);
    const second = fresh(waba);
    stubGraph(first);
    const a = await connect(w.a.projectId, first);
    expect(a.statusCode, a.body).toBe(200);
    const idA = a.json().numbers[0].id as string;
    stubGraph(second);
    const b = await connect(w.a.projectId, second);
    expect(b.statusCode, b.body).toBe(200);
    const idB = b.json().numbers[0].id as string;

    const conv = (
      await raw.query<{ id: string }>(
        `insert into wa_conversations (project_id, number_id, contact_id) values ($1, $2, $3) returning id`,
        [w.a.projectId, idA, w.a.contactId],
      )
    ).rows[0];
    if (!conv) throw new Error('conversation was not stored');
    await raw.query(
      `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, ts)
       values ($1, $2, $3, 'in', 'customer', now())`,
      [w.a.projectId, conv.id, `wamid.r4-${randomUUID()}`],
    );
    const before = {
      conversations: await n('select count(*) as n from wa_conversations where number_id = $1', [
        idA,
      ]),
      messages: await n('select count(*) as n from wa_messages where conversation_id = $1', [
        conv.id,
      ]),
    };

    calls.length = 0;
    const one = await disconnect(w.a.projectId, idA);
    expect(one.statusCode, one.body).toBe(200);
    expect(one.json()).toMatchObject({ ok: true, pages: 0, forms: 0, numbers: 1 });
    expect(calls.some((c) => c.startsWith('DELETE '))).toBe(false);
    expect(
      await n(
        `select count(*) as n from integration_tokens t
         join integrations i on i.id = t.integration_id
         where i.project_id = $1 and i.platform = 'whatsapp' and t.account_ref = $2`,
        [w.a.projectId, waba],
      ),
    ).toBe(1);
    expect((await raw.query('select id from wa_numbers where id = $1', [idA])).rowCount).toBe(1);
    expect({
      conversations: await n('select count(*) as n from wa_conversations where number_id = $1', [
        idA,
      ]),
      messages: await n('select count(*) as n from wa_messages where conversation_id = $1', [
        conv.id,
      ]),
    }).toEqual(before);
    const kept = (
      await raw.query<{ id: string }>('select id from wa_conversations where id = $1', [conv.id])
    ).rows[0];
    expect(kept?.id).toBe(conv.id);

    calls.length = 0;
    stubGraph(second, 500);
    const last = await disconnect(w.a.projectId, idB);
    expect(last.statusCode, last.body).toBe(200);
    expect(calls.filter((c) => c === 'DELETE /:waba/subscribed_apps')).toHaveLength(1);
    expect(
      await n(
        `select count(*) as n from integration_tokens t
         join integrations i on i.id = t.integration_id
         where i.project_id = $1 and i.platform = 'whatsapp' and t.account_ref = $2`,
        [w.a.projectId, waba],
      ),
    ).toBe(0);
    const card = (
      await raw.query<{ status: string; account_label: string | null; note: string | null }>(
        `select status, account_label, note from integrations where project_id = $1 and platform = 'whatsapp'`,
        [w.a.projectId],
      )
    ).rows[0];
    expect(card).toMatchObject({ status: 'not_connected', account_label: null, note: null });

    calls.length = 0;
    const again = await disconnect(w.a.projectId, idB);
    expect(again.json()).toMatchObject({ ok: true, numbers: 0 });
    expect(calls.filter((c) => c.startsWith('DELETE '))).toHaveLength(0);

    const audit = (
      await raw.query<{ meta: string }>(
        `select meta::text as meta from audit_log
         where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'whatsapp'
         order by at desc limit 1`,
        [w.a.projectId],
      )
    ).rows[0];
    expect(audit?.meta ?? '').not.toContain(TOKEN);
    expect(audit?.meta ?? '').not.toContain(first.pnid);

    stubGraph(first);
    const back = await connect(w.a.projectId, first);
    expect(back.statusCode, back.body).toBe(200);
    expect(back.json().numbers[0].id).toBe(idA);
    expect(
      (await raw.query('select id from wa_conversations where id = $1', [conv.id])).rows[0],
    ).toEqual({ id: conv.id });
  });

  it('stores a later message and closes it unrouted, and still records a sibling', async () => {
    const waba = `2${digits(14)}`;
    const gone = fresh(waba);
    const live = fresh(waba);
    stubGraph(gone);
    const a = await connect(w.a.projectId, gone);
    expect(a.statusCode, a.body).toBe(200);
    const idA = a.json().numbers[0].id as string;
    stubGraph(live);
    const b = await connect(w.a.projectId, live);
    expect(b.statusCode, b.body).toBe(200);
    await disconnect(w.a.projectId, idA);

    const wamid = `wamid.r4-unrouted-${randomUUID()}`;
    const stored = await withSystem(null, async (tx) => {
      const [row] = await tx
        .insert(webhookEvents)
        .values({
          provider: 'meta',
          externalId: `sha256:${randomUUID()}`,
          payload: message(gone.pnid, wamid),
        })
        .returning({ id: webhookEvents.id });
      return row;
    });
    if (!stored) throw new Error('event was not stored');
    const out = await processWebhookRow(stored.id);
    expect(out.error).toBe('unrouted');
    expect(await n('select count(*) as n from wa_messages where wa_message_id = $1', [wamid])).toBe(
      0,
    );
    const closed = await withSystem(null, async (tx) => {
      const [row] = await tx.select().from(webhookEvents).where(eq(webhookEvents.id, stored.id));
      return row;
    });
    expect(closed?.processedAt).not.toBeNull();

    const siblingId = `wamid.r4-sibling-${randomUUID()}`;
    const sibling = await withSystem(null, async (tx) => {
      const [row] = await tx
        .insert(webhookEvents)
        .values({
          provider: 'meta',
          externalId: `sha256:${randomUUID()}`,
          payload: message(live.pnid, siblingId),
        })
        .returning({ id: webhookEvents.id });
      return row;
    });
    if (!sibling) throw new Error('sibling event was not stored');
    const kept = await processWebhookRow(sibling.id);
    expect(kept.error).toBeNull();
    expect(
      await n('select count(*) as n from wa_messages where wa_message_id = $1', [siblingId]),
    ).toBe(1);
  });
});

function message(pnid: string, wamid: string) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '100000000000001',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15550001111', phone_number_id: pnid },
              contacts: [{ profile: { name: 'Ada' }, wa_id: '971500000099' }],
              messages: [
                {
                  from: '971500000099',
                  id: wamid,
                  timestamp: '1780000099',
                  type: 'text',
                  text: { body: 'after' },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}
