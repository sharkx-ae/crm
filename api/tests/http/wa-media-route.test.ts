import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxThreadPage } from '../../src/contracts/inbox.ts';
import { waMediaResponse } from '../../src/contracts/whatsapp.ts';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { rawClient, type SeededProject, seedWorld, type World } from '../helpers/db.ts';
import { asSession, buildTestApp, internal, seedUser, signIn } from '../helpers/http.ts';

// R7 S1: the photo route. Staff and the client's own users read it; another client's photo is a 404, a photo that is not
// ready is a 404, the response is never cached and carries only an allowed image type.
const raw = rawClient();
let app: FastifyInstance;
let w: World;
let clientA: string;
let clientB: string;
let manager: string;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 9)]);

type Photo = { messageId: string };
async function photo(p: SeededProject, status: 'ready' | 'pending' | 'failed'): Promise<Photo> {
  const message = (
    await raw.query<{ id: string }>(
      `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       values ($1, $2, $3, 'in', 'customer', 'image', 'caption', now()) returning id`,
      [p.projectId, p.conversationId, `wamid.R7_${randomUUID()}`],
    )
  ).rows[0];
  if (!message) throw new Error('message not stored');
  await raw.query(
    `insert into wa_media (message_id, project_id, media_id, status, mime, bytes, size)
     values ($1, $2, 'm', $3, $4, $5, $6)`,
    [
      message.id,
      p.projectId,
      status,
      status === 'ready' ? 'image/jpeg' : null,
      status === 'ready' ? JPEG : null,
      status === 'ready' ? JPEG.length : null,
    ],
  );
  return { messageId: message.id };
}

const get = (projectId: string, messageId: string, token: string | null) =>
  app.inject({
    method: 'GET',
    url: `/projects/${projectId}/whatsapp/messages/${messageId}/media`,
    headers: token ? asSession(token) : internal(),
  });

let a: Photo;
let b: Photo;
beforeAll(async () => {
  await raw.connect();
  const built = await buildTestApp();
  app = built.app;
  w = await seedWorld();
  clientA = (
    await signIn(
      app,
      built.mail,
      (
        await seedUser({ role: 'client', projectId: w.a.projectId })
      ).email,
    )
  ).token;
  clientB = (
    await signIn(
      app,
      built.mail,
      (
        await seedUser({ role: 'client', projectId: w.b.projectId })
      ).email,
    )
  ).token;
  manager = (await signIn(app, built.mail, (await seedUser({ role: 'manager' })).email)).token;
  a = await photo(w.a, 'ready');
  b = await photo(w.b, 'ready');
});
afterAll(async () => {
  await app.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('GET /projects/:projectId/whatsapp/messages/:messageId/media', () => {
  it('a client user reads its own photo: stored type, bytes, never cached', async () => {
    const res = await get(w.a.projectId, a.messageId, clientA);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    const body = waMediaResponse.parse(res.json());
    expect(body.mediaType).toBe('image/jpeg');
    expect(Buffer.from(body.bytes, 'base64').equals(JPEG)).toBe(true);
  });

  it('staff read any client’s photo', async () => {
    expect((await get(w.a.projectId, a.messageId, manager)).statusCode).toBe(200);
    expect((await get(w.b.projectId, b.messageId, manager)).statusCode).toBe(200);
  });

  it('another client gets 404 on the project, on the photo, and on a swapped project id', async () => {
    const foreignProject = await get(w.b.projectId, b.messageId, clientA);
    expect(foreignProject.statusCode).toBe(404);
    expect(foreignProject.body).not.toContain('image/');
    expect((await get(w.a.projectId, b.messageId, clientA)).statusCode).toBe(404);
    expect((await get(w.b.projectId, a.messageId, clientB)).statusCode).toBe(404);
    expect((await get(w.a.projectId, randomUUID(), clientA)).statusCode).toBe(404);
  });

  it('a signed-out caller gets 401', async () => {
    expect((await get(w.a.projectId, a.messageId, null)).statusCode).toBe(401);
  });

  it('a pending or failed photo is 404 (the thread keeps the label)', async () => {
    for (const status of ['pending', 'failed'] as const) {
      const p = await photo(w.a, status);
      expect((await get(w.a.projectId, p.messageId, clientA)).statusCode, status).toBe(404);
    }
  });

  it('the table refuses a ready row that is not an allowed image or is over 5 MB (no svg, no html)', async () => {
    const p = await photo(w.a, 'pending');
    for (const [mime, size] of [
      ['image/svg+xml', 10],
      ['text/html', 10],
      ['image/jpeg', 5 * 1024 * 1024 + 1],
    ] as const) {
      await expect(
        raw.query(
          `update wa_media set status = 'ready', mime = $2, bytes = $3, size = $4 where message_id = $1`,
          [p.messageId, mime, Buffer.from('x'), size],
        ),
      ).rejects.toThrow();
    }
  });

  it('a stored row with a type outside the allow-list is never served', async () => {
    const p = await photo(w.a, 'pending');
    // Bypass the constraint the way a bad deploy could: the route must still refuse to serve it.
    await raw.query('alter table wa_media drop constraint wa_media_ready_check');
    try {
      await raw.query(
        `update wa_media set status = 'ready', mime = 'image/svg+xml', bytes = $2, size = 5 where message_id = $1`,
        [p.messageId, Buffer.from('<svg/>')],
      );
      expect((await get(w.a.projectId, p.messageId, clientA)).statusCode).toBe(404);
    } finally {
      await raw.query('delete from wa_media where message_id = $1', [p.messageId]);
      await raw.query(
        `alter table wa_media add constraint wa_media_ready_check check ("status" <> 'ready' or ("bytes" is not null and "size" <= 5242880 and "mime" in ('image/jpeg', 'image/png', 'image/webp')))`,
      );
    }
  });
});

describe('the thread reports the photo state, never the bytes', () => {
  it('shows ready for a stored photo and null for text', async () => {
    await raw.query(`update wa_conversations set last_message_at = now() where id = $1`, [
      w.a.conversationId,
    ]);
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/inbox/chats/${w.a.conversationId}/messages`,
      headers: asSession(clientA),
    });
    expect(res.statusCode, res.body).toBe(200);
    const page = inboxThreadPage.parse(res.json());
    const mine = page.messages.find((m) => m.id === a.messageId);
    expect(mine).toMatchObject({ type: 'image', media: 'ready' });
    expect(res.body).not.toContain(JPEG.toString('base64'));
    expect(page.messages.filter((m) => m.type !== 'image').every((m) => !m.media)).toBe(true);
  });
});
