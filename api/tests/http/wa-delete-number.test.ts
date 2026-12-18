import { randomUUID } from 'node:crypto';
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
import { asSession, internal, seedUser, signIn, signInSuperAdmin } from '../helpers/http.ts';
import '../../src/worker/jobs/webhook-process.ts';
import { graphFixture, metaTestEnv, TEST_APP_ID } from '../helpers/whatsapp.ts';

// R7 S2: delete a WhatsApp number. Its chats, messages, photos and the people who were only reachable through it go; a
// person who also chats on another number stays. Staff only. Graph unsubscribe after the commit; its failure keeps the delete.
const mail = memoryTransport();
const raw = rawClient();
const enqueue = vi.fn(async () => 'job-1');
let app: FastifyInstance;
let w: World;
let staff: string;
let manager: string;
let client: string;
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

const connect = (projectId: string, sc: Scenario) =>
  app.inject({
    method: 'POST',
    url: `/projects/${projectId}/whatsapp/connect`,
    headers: asSession(staff),
    payload: {
      code: 'the-code',
      event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
      messagingAccountIds: [sc.waba],
      phoneNumberId: sc.pnid,
      isOnBizApp: true,
    },
  });

const del = (projectId: string, numberId: string, token: string | null = staff) =>
  app.inject({
    method: 'DELETE',
    url: `/projects/${projectId}/whatsapp/numbers/${numberId}`,
    headers: token ? asSession(token) : internal(),
  });
const preview = (projectId: string, numberId: string, token: string = staff) =>
  app.inject({
    method: 'GET',
    url: `/projects/${projectId}/whatsapp/numbers/${numberId}/delete-counts`,
    headers: asSession(token),
  });

const n = async (sql: string, args: unknown[]) =>
  Number((await raw.query<{ n: string }>(sql, args)).rows[0]?.n ?? 0);
const id = async (sql: string, args: unknown[]) => {
  const row = (await raw.query<{ id: string }>(sql, args)).rows[0];
  if (!row) throw new Error('insert returned nothing');
  return row.id;
};

type Chats = {
  projectId: string;
  a: string;
  b: string;
  only: string;
  shared: string;
  other: string;
};

/** Two connected numbers (two WABAs) and three people: one only on A, one on A and B, one only on B. */
async function seedChats(projectId: string): Promise<Chats> {
  const sa = fresh();
  const sb = fresh();
  stubGraph(sa);
  const ra = await connect(projectId, sa);
  expect(ra.statusCode, ra.body).toBe(200);
  stubGraph(sb);
  const rb = await connect(projectId, sb);
  expect(rb.statusCode, rb.body).toBe(200);
  const a = ra.json().numbers[0].id as string;
  const b = rb.json().numbers[0].id as string;
  const person = (name: string) =>
    id(`insert into contacts (project_id, name, phone_e164) values ($1, $2, $3) returning id`, [
      projectId,
      name,
      `+9715${digits(8)}`,
    ]);
  const only = await person('Only A');
  const shared = await person('Both');
  const other = await person('Only B');
  const stage = await id(`select id from pipeline_stages where project_id = $1 limit 1`, [
    projectId,
  ]);
  for (const c of [only, shared, other]) {
    await raw.query(
      `insert into leads (project_id, contact_id, source, external_id, stage_id)
       values ($1, $2, 'whatsapp', $3, $4)`,
      [projectId, c, `wamid.r7-lead-${randomUUID()}`, stage],
    );
  }
  const chat = async (number: string, contact: string, messages: number) => {
    const conv = await id(
      `insert into wa_conversations (project_id, number_id, contact_id, last_message_at)
       values ($1, $2, $3, now()) returning id`,
      [projectId, number, contact],
    );
    for (let i = 0; i < messages; i++) {
      await raw.query(
        `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, ts)
         values ($1, $2, $3, 'in', 'customer', now())`,
        [projectId, conv, `wamid.r7-${randomUUID()}`],
      );
    }
  };
  await chat(a, only, 3);
  await chat(a, shared, 2);
  await chat(b, shared, 4);
  await chat(b, other, 1);
  return { projectId, a, b, only, shared, other };
}

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  app = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
  await app.ready();
  w = await seedWorld();
  staff = (await signInSuperAdmin(app, mail)).token;
  manager = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  client = (
    await signIn(app, mail, (await seedUser({ role: 'client', projectId: w.a.projectId })).email)
  ).token;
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

describe('delete a WhatsApp number', () => {
  it('refuses a signed-out caller (401), a client user (403) and a missing number (404)', async () => {
    const c = await seedChats(w.a.projectId);
    expect((await del(w.a.projectId, c.a, null)).statusCode).toBe(401);
    expect((await del(w.a.projectId, c.a, client)).statusCode).toBe(403);
    expect((await preview(w.a.projectId, c.a, client)).statusCode).toBe(403);
    expect((await del(w.a.projectId, randomUUID())).statusCode).toBe(404);
    expect(await n('select count(*) as n from wa_numbers where id = $1', [c.a])).toBe(1);
  });

  it("another client's number under this project id is 404 and stays", async () => {
    const c = await seedChats(w.b.projectId);
    expect((await del(w.a.projectId, c.a, manager)).statusCode).toBe(404);
    expect(await n('select count(*) as n from wa_numbers where id = $1', [c.a])).toBe(1);
  });

  it('removes the number, chats, messages and only-here people; keeps the shared person and the other number', async () => {
    const c = await seedChats(w.a.projectId);
    // One stored photo and one pending one on this number: only the stored one is counted, and both go.
    const msgs = (
      await raw.query<{ id: string }>(
        `select m.id from wa_messages m join wa_conversations c on c.id = m.conversation_id
         where c.number_id = $1 order by m.id limit 2`,
        [c.a],
      )
    ).rows;
    await raw.query(
      `insert into wa_media (message_id, project_id, media_id, status, mime, bytes, size)
       values ($1, $3, 'm1', 'ready', 'image/png', '\\x89504e47'::bytea, 4), ($2, $3, 'm2', 'pending', null, null, null)`,
      [msgs[0]?.id, msgs[1]?.id, w.a.projectId],
    );
    const pre = await preview(w.a.projectId, c.a, manager);
    expect(pre.statusCode, pre.body).toBe(200);
    expect(pre.json()).toEqual({ chats: 2, messages: 5, photos: 1, contacts: 1 });

    const onlyKey = (
      await raw.query<{ external_id: string }>(
        `select external_id from leads where contact_id = $1`,
        [c.only],
      )
    ).rows[0]?.external_id;
    const res = await del(w.a.projectId, c.a, manager);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual(pre.json()); // the counts shown are what was removed

    // No row for the number remains anywhere.
    expect(await n('select count(*) as n from wa_numbers where id = $1', [c.a])).toBe(0);
    expect(await n('select count(*) as n from wa_conversations where number_id = $1', [c.a])).toBe(
      0,
    );
    expect(
      await n(
        `select count(*) as n from wa_messages m
         where m.conversation_id not in (select id from wa_conversations)`,
        [],
      ),
    ).toBe(0);
    expect(
      await n(`select count(*) as n from wa_media where message_id = any($1)`, [
        msgs.map((m) => m.id),
      ]),
    ).toBe(0);
    // The person only on this number is gone with their lead and a tombstone; the others stay.
    expect(await n('select count(*) as n from contacts where id = $1', [c.only])).toBe(0);
    expect(await n('select count(*) as n from leads where contact_id = $1', [c.only])).toBe(0);
    expect(
      await n(
        `select count(*) as n from deleted_lead_keys where project_id = $1 and external_id = $2`,
        [w.a.projectId, onlyKey],
      ),
    ).toBe(1);
    expect(await n('select count(*) as n from contacts where id = $1', [c.shared])).toBe(1);
    expect(await n('select count(*) as n from leads where contact_id = $1', [c.shared])).toBe(1);
    expect(await n('select count(*) as n from contacts where id = $1', [c.other])).toBe(1);
    // The shared person keeps their chat on the other number (4 messages); the other number is untouched.
    expect(await n('select count(*) as n from wa_numbers where id = $1', [c.b])).toBe(1);
    expect(
      await n(
        `select count(*) as n from wa_messages m join wa_conversations c on c.id = m.conversation_id
         where c.number_id = $1`,
        [c.b],
      ),
    ).toBe(5);
    // One audit row for the whole action: ids and counts, no phone number.
    const audits = (
      await raw.query<{ meta: string }>(
        `select meta::text as meta from audit_log where project_id = $1 and entity_id = $2`,
        [w.a.projectId, c.a],
      )
    ).rows;
    expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0]?.meta ?? '{}')).toEqual({
      chats: 2,
      messages: 5,
      photos: 1,
      contacts: 1,
    });
    expect(await n(`select count(*) as n from audit_log where entity_id = $1`, [c.only])).toBe(0);
    // A second call on the missing number is 404.
    expect((await del(w.a.projectId, c.a, manager)).statusCode).toBe(404);
  });

  it('unsubscribes once for the last number on a WABA and keeps the delete when Graph fails', async () => {
    const c = await seedChats(w.a.projectId);
    const waba = (
      await raw.query<{ waba_id: string }>(`select waba_id from wa_numbers where id = $1`, [c.a])
    ).rows[0]?.waba_id as string;
    stubGraph({ waba, pnid: '1', display: '' }, 500);
    const res = await del(w.a.projectId, c.a);
    expect(res.statusCode, res.body).toBe(200);
    expect(calls.filter((x) => x === 'DELETE /:waba/subscribed_apps')).toHaveLength(1);
    expect(await n('select count(*) as n from wa_numbers where id = $1', [c.a])).toBe(0);
    expect(
      await n(
        `select count(*) as n from integration_tokens t join integrations i on i.id = t.integration_id
         where i.project_id = $1 and t.account_ref = $2`,
        [w.a.projectId, waba],
      ),
    ).toBe(0);
    // The other number's token and subscription are untouched.
    expect(await n('select count(*) as n from wa_numbers where id = $1', [c.b])).toBe(1);
  });

  it('a message that arrives after the delete recreates no chat and no contact', async () => {
    const c = await seedChats(w.a.projectId);
    const pnid = (
      await raw.query<{ phone_number_id: string }>(
        `select phone_number_id from wa_numbers where id = $1`,
        [c.a],
      )
    ).rows[0]?.phone_number_id as string;
    const before = await n('select count(*) as n from contacts where project_id = $1', [
      w.a.projectId,
    ]);
    expect((await del(w.a.projectId, c.a)).statusCode).toBe(200);
    const afterDelete = await n('select count(*) as n from contacts where project_id = $1', [
      w.a.projectId,
    ]);
    expect(afterDelete).toBe(before - 1);

    const wamid = `wamid.r7-late-${randomUUID()}`;
    const stored = await withSystem(null, async (tx) => {
      const [row] = await tx
        .insert(webhookEvents)
        .values({
          provider: 'meta',
          externalId: `sha256:${randomUUID()}`,
          payload: {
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
                      contacts: [{ profile: { name: 'Late' }, wa_id: '971500000077' }],
                      messages: [
                        {
                          from: '971500000077',
                          id: wamid,
                          timestamp: '1780000099',
                          type: 'text',
                          text: { body: 'late' },
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        })
        .returning({ id: webhookEvents.id });
      return row;
    });
    if (!stored) throw new Error('event was not stored');
    await processWebhookRow(stored.id);
    expect(await n('select count(*) as n from wa_messages where wa_message_id = $1', [wamid])).toBe(
      0,
    );
    expect(
      await n('select count(*) as n from contacts where project_id = $1', [w.a.projectId]),
    ).toBe(afterDelete);
  });
});
