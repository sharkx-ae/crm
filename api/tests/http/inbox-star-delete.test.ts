import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, buildTestApp, type Mail, seedUser, signIn } from '../helpers/http.ts';

// R9: Recent and Starred tabs, a per-user star, and Delete chat (staff only, one audit row, counts only).
const db = rawClient();
let app: FastifyInstance;
let mail: Mail;
let w: World;
let manager: string;
let otherManager: string;
let client: string;
let fresh: string; // a chat with a message today
let old: string; // a chat whose last message is 30 days old

const get = (token: string, url: string) =>
  app.inject({ method: 'GET', url, headers: asSession(token) });
const send = (token: string, method: 'POST' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url, headers: asSession(token), payload });
const n = async (sql: string, args: unknown[]) =>
  Number((await db.query<{ n: string }>(sql, args)).rows[0]?.n ?? 0);

async function chat(daysAgo: number): Promise<string> {
  const contact = (
    await db.query<{ id: string }>(
      `insert into contacts (project_id, name, phone_e164) values ($1, 'R9', $2) returning id`,
      [w.a.projectId, `+9715${Math.floor(1e7 + Math.random() * 9e7)}`],
    )
  ).rows[0]?.id as string;
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  const conv = (
    await db.query<{ id: string }>(
      `insert into wa_conversations (project_id, number_id, contact_id, last_message_at, last_inbound_at)
       values ($1, $2, $3, $4, $4) returning id`,
      [w.a.projectId, w.a.numberId, contact, at],
    )
  ).rows[0]?.id as string;
  for (const text of ['one', 'two']) {
    await db.query(
      `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       values ($1, $2, $3, 'in', 'customer', 'text', $4, $5)`,
      [w.a.projectId, conv, `wamid.r9-${randomUUID()}`, text, at],
    );
  }
  return conv;
}

const list = async (token: string, tab: string) => {
  const res = await get(token, `/projects/${w.a.projectId}/inbox/chats?tab=${tab}&limit=50`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().chats as { conversationId: string; starred: boolean }[];
};

beforeAll(async () => {
  ({ app, mail } = await buildTestApp());
  await db.connect();
  w = await seedWorld();
  manager = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  otherManager = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  client = (
    await signIn(app, mail, (await seedUser({ role: 'client', projectId: w.a.projectId })).email)
  ).token;
  fresh = await chat(0);
  old = await chat(30);
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('Recent tab', () => {
  it('lists chats with a message in the last 7 days, not older ones', async () => {
    const recent = (await list(manager, 'recent')).map((c) => c.conversationId);
    expect(recent).toContain(fresh);
    expect(recent).not.toContain(old);
    const all = (await list(manager, 'all')).map((c) => c.conversationId);
    expect(all).toEqual(expect.arrayContaining([fresh, old]));
  });
});

describe('star', () => {
  it('a star is private to the user who set it and drives the Starred tab', async () => {
    const on = await send(manager, 'POST', `/projects/${w.a.projectId}/inbox/chats/${old}/star`, {
      starred: true,
    });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json()).toEqual({ starred: true });
    // Setting it twice is fine.
    const again = await send(
      manager,
      'POST',
      `/projects/${w.a.projectId}/inbox/chats/${old}/star`,
      {
        starred: true,
      },
    );
    expect(again.statusCode).toBe(200);
    expect(
      await n(`select count(*) as n from wa_conversation_stars where conversation_id = $1`, [old]),
    ).toBe(1);

    const mine = await list(manager, 'starred');
    expect(mine.map((c) => c.conversationId)).toEqual([old]);
    expect(mine[0]?.starred).toBe(true);
    expect(await list(otherManager, 'starred')).toEqual([]);
    const theirAll = await list(otherManager, 'all');
    expect(theirAll.find((c) => c.conversationId === old)?.starred).toBe(false);

    const off = await send(manager, 'POST', `/projects/${w.a.projectId}/inbox/chats/${old}/star`, {
      starred: false,
    });
    expect(off.json()).toEqual({ starred: false });
    expect(await list(manager, 'starred')).toEqual([]);
  });

  it('is 404 for an unknown chat and for a chat of another project, and writes no audit row', async () => {
    const before = await n(`select count(*) as n from audit_log where action like 'wa_chat.%'`, []);
    for (const id of [randomUUID(), w.b.conversationId]) {
      const res = await send(manager, 'POST', `/projects/${w.a.projectId}/inbox/chats/${id}/star`, {
        starred: true,
      });
      expect(res.statusCode).toBe(404);
    }
    expect(await n(`select count(*) as n from audit_log where action like 'wa_chat.%'`, [])).toBe(
      before,
    );
  });

  it('a client user can star a chat of their own project', async () => {
    const res = await send(client, 'POST', `/projects/${w.a.projectId}/inbox/chats/${fresh}/star`, {
      starred: true,
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe('delete chat', () => {
  it('is staff only: a client gets 403 and nothing is removed', async () => {
    const res = await send(client, 'DELETE', `/projects/${w.a.projectId}/inbox/chats/${fresh}`);
    expect(res.statusCode).toBe(403);
    expect(await n(`select count(*) as n from wa_conversations where id = $1`, [fresh])).toBe(1);
  });

  it('removes the chat, its messages and photos, keeps the person, and writes one audit row with counts', async () => {
    const msg = (
      await db.query<{ id: string }>(
        `select id from wa_messages where conversation_id = $1 order by ts limit 1`,
        [old],
      )
    ).rows[0]?.id as string;
    await db.query(
      `insert into wa_media (project_id, message_id, media_id, mime, bytes, size, status)
       values ($1, $2, 'm1', 'image/png', '\\x89504e47'::bytea, 4, 'ready')`,
      [w.a.projectId, msg],
    );
    await send(manager, 'POST', `/projects/${w.a.projectId}/inbox/chats/${old}/star`, {
      starred: true,
    });
    const contact = (
      await db.query<{ contact_id: string }>(
        `select contact_id from wa_conversations where id = $1`,
        [old],
      )
    ).rows[0]?.contact_id as string;

    const res = await send(manager, 'DELETE', `/projects/${w.a.projectId}/inbox/chats/${old}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ deleted: true, messages: 2, photos: 1 });
    expect(await n(`select count(*) as n from wa_conversations where id = $1`, [old])).toBe(0);
    expect(await n(`select count(*) as n from wa_messages where conversation_id = $1`, [old])).toBe(
      0,
    );
    expect(await n(`select count(*) as n from wa_media where message_id = $1`, [msg])).toBe(0);
    expect(
      await n(`select count(*) as n from wa_conversation_stars where conversation_id = $1`, [old]),
    ).toBe(0);
    expect(await n(`select count(*) as n from contacts where id = $1`, [contact])).toBe(1);

    const rows = (
      await db.query<{ meta: Record<string, unknown>; entity_id: string }>(
        `select meta, entity_id from audit_log where action = 'wa_chat.deleted' and entity_id = $1`,
        [old],
      )
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.meta).toEqual({ messages: 2, photos: 1 });
    expect(JSON.stringify(rows[0])).not.toMatch(/one|two|\+971/);
  });

  it('is 404 the second time and for a chat of another project', async () => {
    expect(
      (await send(manager, 'DELETE', `/projects/${w.a.projectId}/inbox/chats/${old}`)).statusCode,
    ).toBe(404);
    const other = await send(
      manager,
      'DELETE',
      `/projects/${w.a.projectId}/inbox/chats/${w.b.conversationId}`,
    );
    expect(other.statusCode).toBe(404);
    expect(
      await n(`select count(*) as n from wa_conversations where id = $1`, [w.b.conversationId]),
    ).toBe(1);
  });
});
