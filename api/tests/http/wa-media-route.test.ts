import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxThreadPage } from '../../src/contracts/inbox.ts';
import { waMediaResponse } from '../../src/contracts/whatsapp.ts';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { rawClient, type SeededProject, seedWorld, type World } from '../helpers/db.ts';
import { MP4, OGG_OPUS, PDF } from '../helpers/files.ts';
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
async function photo(
  p: SeededProject,
  status: 'ready' | 'pending' | 'failed',
  o: { type?: string; mime?: string; bytes?: Buffer; fileName?: string } = {},
): Promise<Photo> {
  const bytes = o.bytes ?? JPEG;
  const mime = o.mime ?? 'image/jpeg';
  const message = (
    await raw.query<{ id: string }>(
      `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       values ($1, $2, $3, 'in', 'customer', $4, 'caption', now()) returning id`,
      [p.projectId, p.conversationId, `wamid.R7_${randomUUID()}`, o.type ?? 'image'],
    )
  ).rows[0];
  if (!message) throw new Error('message not stored');
  await raw.query(
    `insert into wa_media (message_id, project_id, media_id, status, mime, bytes, size, file_name)
     values ($1, $2, 'm', $3, $4, $5, $6, $7)`,
    [
      message.id,
      p.projectId,
      status,
      status === 'ready' ? mime : null,
      status === 'ready' ? bytes : null,
      status === 'ready' ? bytes.length : null,
      o.fileName ?? null,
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

  it('a document is a download with its name; video and voice notes are inline (R15 D6)', async () => {
    const doc = await photo(w.a, 'ready', {
      type: 'document',
      mime: 'application/pdf',
      bytes: PDF,
      fileName: 'Brochure 2026.pdf',
    });
    const res = waMediaResponse.parse((await get(w.a.projectId, doc.messageId, clientA)).json());
    expect(res).toMatchObject({
      mediaType: 'application/pdf',
      disposition: 'attachment',
      fileName: 'Brochure 2026.pdf',
    });
    // A photo sent as a document is still a download.
    const asDoc = await photo(w.a, 'ready', { type: 'document' });
    expect(
      waMediaResponse.parse((await get(w.a.projectId, asDoc.messageId, clientA)).json())
        .disposition,
    ).toBe('attachment');
    for (const [type, mime, bytes] of [
      ['video', 'video/mp4', MP4],
      ['audio', 'audio/ogg', OGG_OPUS],
      ['image', 'image/jpeg', JPEG],
    ] as const) {
      const m = await photo(w.a, 'ready', { type, mime, bytes });
      const out = waMediaResponse.parse((await get(w.a.projectId, m.messageId, clientA)).json());
      expect(out, type).toMatchObject({ mediaType: mime, disposition: 'inline' });
    }
    // Another client never sees it.
    expect((await get(w.b.projectId, doc.messageId, clientB)).statusCode).toBe(404);
  });

  it('a stored name that does not fit its type downloads under the type’s own extension (review C1)', async () => {
    const old = await photo(w.a, 'ready', {
      type: 'document',
      mime: 'text/plain',
      bytes: Buffer.from('plain text'),
      fileName: 'invoice.js',
    });
    const out = waMediaResponse.parse((await get(w.a.projectId, old.messageId, clientA)).json());
    expect(out).toMatchObject({ disposition: 'attachment', fileName: 'invoice.txt' });
  });

  it('the thread tells the name, size and type of a file, and the "too large" size of a failed one', async () => {
    const doc = await photo(w.a, 'ready', {
      type: 'document',
      mime: 'application/pdf',
      bytes: PDF,
      fileName: 'Plan.pdf',
    });
    const big = await photo(w.a, 'failed', { type: 'document', fileName: 'Huge.pdf' });
    await raw.query('update wa_media set size = $2, mime = $3 where message_id = $1', [
      big.messageId,
      20 * 1024 * 1024,
      'application/pdf',
    ]);
    await raw.query(`update wa_conversations set last_message_at = now() where id = $1`, [
      w.a.conversationId,
    ]);
    const res = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/inbox/chats/${w.a.conversationId}/messages`,
      headers: asSession(clientA),
    });
    const page = inboxThreadPage.parse(res.json());
    expect(page.messages.find((m) => m.id === doc.messageId)).toMatchObject({
      type: 'document',
      media: 'ready',
      file: { name: 'Plan.pdf', size: PDF.length, mime: 'application/pdf' },
    });
    expect(page.messages.find((m) => m.id === big.messageId)).toMatchObject({
      media: 'failed',
      file: { name: 'Huge.pdf', size: 20 * 1024 * 1024 },
    });
    expect(res.body).not.toContain(PDF.toString('base64'));
  });

  it('the table refuses a ready row that is not an allowed file or is over 16 MB (no svg, html, archive)', async () => {
    const p = await photo(w.a, 'pending');
    for (const [mime, size] of [
      ['image/svg+xml', 10],
      ['text/html', 10],
      ['application/zip', 10],
      ['application/x-msdownload', 10],
      ['image/jpeg', 16 * 1024 * 1024 + 1],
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
        `alter table wa_media add constraint wa_media_ready_check check ("status" <> 'ready' or ("bytes" is not null and "size" <= 16777216 and "mime" in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/3gpp', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'application/pdf', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')))`,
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
    expect(page.messages.filter((m) => m.type === 'text').every((m) => !m.media)).toBe(true);
  });
});
