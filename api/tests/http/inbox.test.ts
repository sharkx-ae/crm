import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import * as rateLimit from '../../src/lib/rate-limit/index.ts';
import { expectClientSafe } from '../helpers/client-safe.ts';
import { asSession, buildTestApp, type Mail, seedUser, signIn } from '../helpers/http.ts';
import { inboxDb, seedInboxChat, seedInboxProject } from '../helpers/inbox-seed.ts';

const NOT_FOUND = { error: { code: 'NOT_FOUND' } };
const at = (iso: string) => new Date(iso);

let app: FastifyInstance;
let mail: Mail;
let token = '';
let clientToken = '';
let projectId = '';
let userId = '';
let otherProject = '';
let otherUser = '';
let conversationId = '';
let otherConversation = '';
let otherPhone = '';
const db = inboxDb();

beforeAll(async () => {
  await db.connect();
  ({ app, mail } = await buildTestApp());
  const world = await seedInboxProject(db, { onboardedAt: at('2026-01-01T00:00:00Z') });
  projectId = world.projectId;
  userId = world.userId;
  const chat = await seedInboxChat(db, projectId, world.numberId, {
    name: 'Lina',
    messages: [
      {
        direction: 'in',
        origin: 'customer',
        type: 'text',
        text: 'hello',
        ts: at('2026-06-01T12:00:00.000Z'),
      },
    ],
  });
  conversationId = chat.conversationId;
  const other = await seedInboxProject(db);
  otherProject = other.projectId;
  otherUser = other.userId;
  const foreign = await seedInboxChat(db, other.projectId, other.numberId, {
    name: 'Other',
    messages: [
      {
        direction: 'in',
        origin: 'customer',
        type: 'text',
        text: 'secret',
        ts: at('2026-06-01T12:00:00.000Z'),
      },
    ],
  });
  otherConversation = foreign.conversationId;
  otherPhone = foreign.phone;
  const manager = await seedUser({ role: 'manager' });
  token = (await signIn(app, mail, manager.email)).token;
  const client = await seedUser({ role: 'client', projectId });
  clientToken = (await signIn(app, mail, client.email)).token;
});

afterAll(async () => {
  await app.close();
  for (const id of [projectId, otherProject]) {
    if (id) await db.query('delete from projects where id = $1', [id]);
  }
  for (const id of [userId, otherUser]) {
    if (id) await db.query('delete from users where id = $1', [id]);
  }
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const get = (url: string, session = token) =>
  app.inject({ method: 'GET', url, headers: asSession(session) });

describe('inbox routes', () => {
  it('reads a summary and a chat page, and rejects a limit of 51', async () => {
    const summary = await get(`/projects/${projectId}/inbox/summary`);
    expect(summary.statusCode).toBe(200);
    expect(summary.json().totalChats).toBe(1);
    expectClientSafe(summary.body);
    expect(summary.body).not.toContain(otherPhone);
    expect(summary.body).not.toContain(otherConversation);

    const chats = await get(`/projects/${projectId}/inbox/chats`);
    expect(chats.statusCode).toBe(200);
    expect(chats.json().chats.map((c: { conversationId: string }) => c.conversationId)).toEqual([
      conversationId,
    ]);
    expectClientSafe(chats.body);

    const tooMany = await get(`/projects/${projectId}/inbox/chats?limit=51`);
    expect(tooMany.statusCode).toBe(422);
    expect(tooMany.json().error.code).toBe('VALIDATION');
    expect(tooMany.json().error.details.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'limit' })]),
    );
  });

  it('returns the thread, and a bad cursor is 422', async () => {
    const thread = await get(`/projects/${projectId}/inbox/chats/${conversationId}/messages`);
    expect(thread.statusCode).toBe(200);
    expect(thread.json().chat.conversationId).toBe(conversationId);
    expect(thread.json().messages).toHaveLength(1);
    expect(thread.body).not.toContain('wamid');
    expectClientSafe(thread.body);

    const bad = await get(
      `/projects/${projectId}/inbox/chats/${conversationId}/messages?before=%%%`,
    );
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.details.issues).toEqual([{ path: 'cursor', code: 'invalid' }]);
  });

  it('hides another project and an unknown id with the same body', async () => {
    const foreign = await get(`/projects/${otherProject}/inbox/summary`, clientToken);
    const unknown = await get(`/projects/${randomUUID()}/inbox/summary`, clientToken);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual(NOT_FOUND);
    expect(unknown.json()).toEqual(foreign.json());

    const mixed = await get(`/projects/${projectId}/inbox/chats/${otherConversation}/messages`);
    const missing = await get(`/projects/${projectId}/inbox/chats/${randomUUID()}/messages`);
    expect(mixed.statusCode).toBe(404);
    expect(mixed.json()).toEqual(missing.json());
    expect(mixed.body).not.toContain(otherPhone);
    expect(mixed.body).not.toContain(otherConversation);
  });

  it('marks a chat read without an audit row', async () => {
    const before = await db.query<{ n: string }>(
      'select count(*)::text as n from audit_log where project_id = $1',
      [projectId],
    );
    const res = await app.inject({
      method: 'POST',
      url: `/projects/${projectId}/inbox/chats/${conversationId}/read`,
      headers: asSession(token),
      payload: { readUpTo: '2026-06-01T12:00:00.000Z' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().readUpTo).toBe('2026-06-01T12:00:00.000Z');
    const after = await db.query<{ n: string }>(
      'select count(*)::text as n from audit_log where project_id = $1',
      [projectId],
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
    const hidden = await app.inject({
      method: 'POST',
      url: `/projects/${projectId}/inbox/chats/${otherConversation}/read`,
      headers: asSession(token),
      payload: { readUpTo: '2026-06-01T12:00:00.000Z' },
    });
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual(NOT_FOUND);
  });

  it('a client of the project reads the same chat, and the body stays client-safe', async () => {
    const chats = await get(`/projects/${projectId}/inbox/chats`, clientToken);
    expect(chats.statusCode).toBe(200);
    expect(chats.json().chats.map((c: { conversationId: string }) => c.conversationId)).toContain(
      conversationId,
    );
    expectClientSafe(chats.body);
    const foreign = await get(`/projects/${otherProject}/inbox/chats`, clientToken);
    expect(foreign.json()).toEqual(NOT_FOUND);
  });

  it('the 61st summary in a minute is 429, and the 31st search is 429', async () => {
    const pollUser = await seedUser({ role: 'manager' });
    const pollToken = (await signIn(app, mail, pollUser.email)).token;
    let last = await get(`/projects/${projectId}/inbox/summary`, pollToken);
    for (let i = 0; i < 60; i++)
      last = await get(`/projects/${projectId}/inbox/summary`, pollToken);
    expect(last.statusCode).toBe(429);
    expect(last.json().error.code).toBe('RATE_LIMITED');
    expect(last.json().error.retryAfterSec).toBeGreaterThan(0);

    const searchUser = await seedUser({ role: 'manager' });
    const searchToken = (await signIn(app, mail, searchUser.email)).token;
    let search = await get(`/projects/${projectId}/inbox/chats?q=Li`, searchToken);
    for (let i = 0; i < 30; i++) {
      search = await get(`/projects/${projectId}/inbox/chats?q=Li`, searchToken);
    }
    expect(search.statusCode).toBe(429);
    expect(search.json().error.code).toBe('RATE_LIMITED');
  }, 60_000);

  it('a limiter failure still returns the summary', async () => {
    const before = await db.query<{ n: string }>(
      `select count(*)::text as n from error_log where fingerprint = 'inbox:limiter'`,
    );
    const spy = vi.spyOn(rateLimit, 'hit').mockRejectedValueOnce(new Error('limiter down'));
    try {
      const res = await get(`/projects/${projectId}/inbox/summary`);
      expect(res.statusCode).toBe(200);
      expect(res.json().totalChats).toBe(1);
    } finally {
      spy.mockRestore();
    }
    const after = await db.query<{ n: string }>(
      `select count(*)::text as n from error_log where fingerprint = 'inbox:limiter'`,
    );
    expect(Number(after.rows[0]?.n)).toBe(Number(before.rows[0]?.n) + 1);
  });
});
