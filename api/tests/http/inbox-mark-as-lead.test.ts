import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, buildTestApp, type Mail, seedUser, signIn } from '../helpers/http.ts';

// A WhatsApp chat is not a lead until a person marks it as one. Staff and the client's own users can; nobody can
// across clients; marking twice never makes a second lead; the timeline and the audit row name who did it.
const db = rawClient();
let app: FastifyInstance;
let mail: Mail;
let w: World;
let manager: { token: string; id: string };
let client: { token: string; id: string };

const mark = (token: string, projectId: string, conversationId: string) =>
  app.inject({
    method: 'POST',
    url: `/projects/${projectId}/whatsapp/conversations/${conversationId}/lead`,
    headers: asSession(token),
  });
const n = async (sql: string, args: unknown[]) =>
  Number((await db.query<{ n: string }>(sql, args)).rows[0]?.n ?? 0);

async function chat(projectId: string, numberId: string): Promise<string> {
  const contact = (
    await db.query<{ id: string }>(
      `insert into contacts (project_id, name, phone_e164) values ($1, 'Chat Person', $2) returning id`,
      [projectId, `+9715${Math.floor(1e7 + Math.random() * 9e7)}`],
    )
  ).rows[0]?.id as string;
  const conv = (
    await db.query<{ id: string }>(
      `insert into wa_conversations (project_id, number_id, contact_id, last_message_at, last_inbound_at)
       values ($1, $2, $3, now(), now()) returning id`,
      [projectId, numberId, contact],
    )
  ).rows[0]?.id as string;
  await db.query(
    `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
     values ($1, $2, $3, 'in', 'customer', 'text', 'hi', now())`,
    [projectId, conv, `wamid.mal-${randomUUID()}`],
  );
  return conv;
}

const leadOf = async (conv: string) =>
  (
    await db.query<{ id: string; source: string; status: string }>(
      `select l.id, l.source, l.status from leads l
       join wa_conversations c on c.contact_id = l.contact_id where c.id = $1`,
      [conv],
    )
  ).rows;

beforeAll(async () => {
  ({ app, mail } = await buildTestApp());
  await db.connect();
  w = await seedWorld();
  const m = await seedUser({ role: 'manager' });
  manager = { token: (await signIn(app, mail, m.email)).token, id: m.id };
  const c = await seedUser({ role: 'client', projectId: w.a.projectId });
  client = { token: (await signIn(app, mail, c.email)).token, id: c.id };
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('mark a chat as a lead', () => {
  it('a chat has no lead; a manager marks it: one whatsapp lead, named in the timeline and the audit', async () => {
    const conv = await chat(w.a.projectId, w.a.numberId);
    expect(await leadOf(conv)).toEqual([]);

    const res = await mark(manager.token, w.a.projectId, conv);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ created: true });

    const leads = await leadOf(conv);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ source: 'whatsapp', status: 'new' });
    const leadId = leads[0]?.id as string;
    expect(res.json().leadId).toBe(leadId);

    const event = (
      await db.query<{ actor_kind: string; actor_id: string }>(
        `select actor_kind, actor_id from lead_events where lead_id = $1 and kind = 'marked_from_chat'`,
        [leadId],
      )
    ).rows;
    expect(event).toEqual([{ actor_kind: 'user', actor_id: manager.id }]);
    expect(
      await n(
        `select count(*) as n from audit_log where entity_id = $1 and action = 'lead.marked_from_chat' and actor_id = $2`,
        [leadId, manager.id],
      ),
    ).toBe(1);

    // The inbox thread now carries the lead, so the qualification buttons appear.
    const thread = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/inbox/chats/${conv}/messages`,
      headers: asSession(manager.token),
    });
    expect(thread.json().chat.lead).toMatchObject({ id: leadId, status: 'new' });
  });

  it('marking again returns the same lead and makes no second one', async () => {
    const conv = await chat(w.a.projectId, w.a.numberId);
    const first = await mark(manager.token, w.a.projectId, conv);
    const again = await mark(manager.token, w.a.projectId, conv);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toEqual({ leadId: first.json().leadId, created: false });
    expect(await leadOf(conv)).toHaveLength(1);
  });

  it("a client user marks a chat of their own client; the timeline names a 'client' actor", async () => {
    const conv = await chat(w.a.projectId, w.a.numberId);
    const res = await mark(client.token, w.a.projectId, conv);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ created: true });
    const kind = (
      await db.query<{ actor_kind: string }>(
        `select actor_kind from lead_events where lead_id = $1 and kind = 'marked_from_chat'`,
        [res.json().leadId],
      )
    ).rows[0]?.actor_kind;
    expect(kind).toBe('client');
  });

  it('a client of another client, and a chat id that is not in the project, are refused and create nothing', async () => {
    const conv = await chat(w.a.projectId, w.a.numberId);
    const foreign = (
      await signIn(app, mail, (await seedUser({ role: 'client', projectId: w.b.projectId })).email)
    ).token;
    const refused = await mark(foreign, w.a.projectId, conv);
    expect([403, 404]).toContain(refused.statusCode);
    expect(await leadOf(conv)).toEqual([]);

    const other = await chat(w.b.projectId, w.b.numberId);
    const wrongProject = await mark(manager.token, w.a.projectId, other);
    expect(wrongProject.statusCode).toBe(404);
    expect(await leadOf(other)).toEqual([]);

    const missing = await mark(manager.token, w.a.projectId, randomUUID());
    expect(missing.statusCode).toBe(404);
  });

  it('needs a session', async () => {
    const conv = await chat(w.a.projectId, w.a.numberId);
    const res = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/whatsapp/conversations/${conv}/lead`,
    });
    expect([401, 404]).toContain(res.statusCode);
    expect(await leadOf(conv)).toEqual([]);
  });
});
