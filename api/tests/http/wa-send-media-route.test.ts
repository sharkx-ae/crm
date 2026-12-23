import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waSendResponse } from '../../src/contracts/whatsapp.ts';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { DOCX, EXE, PDF, PNG } from '../helpers/files.ts';
import { asSession, buildTestApp, internal, seedUser, signIn } from '../helpers/http.ts';

// R15 S2/S3: the upload route. Raw bytes (octet-stream), a per-route 16 MB limit, the same 404 for a client of another
// project, a 401 without a session, and exactly one audit row per send with no file name, caption or bytes in it.
const raw = rawClient();
let app: FastifyInstance;
let w: World;
let clientA: string;
let clientB: string;
let manager: string;

beforeAll(async () => {
  await raw.connect();
  const built = await buildTestApp();
  app = built.app;
  w = await seedWorld();
  const mk = async (role: 'client' | 'manager', projectId?: string) =>
    (
      await signIn(
        app,
        built.mail,
        (
          await seedUser({ role, ...(projectId ? { projectId } : {}) })
        ).email,
      )
    ).token;
  clientA = await mk('client', w.a.projectId);
  clientB = await mk('client', w.b.projectId);
  manager = await mk('manager');
  // Both chats are open (the customer wrote a minute ago) and their numbers are connected.
  await raw.query(
    `update wa_conversations set last_inbound_at = now() - interval '1 minute', last_message_at = now() where id = any($1)`,
    [[w.a.conversationId, w.b.conversationId]],
  );
  await raw.query(
    `update wa_numbers set health = 'connected', health_reason = null where project_id = any($1)`,
    [[w.a.projectId, w.b.projectId]],
  );
});
afterAll(async () => {
  await app.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const post = (
  projectId: string,
  conversationId: string,
  token: string | null,
  body: Buffer | string,
  query: Record<string, string> = {},
  contentType = 'application/octet-stream',
) => {
  const q = new URLSearchParams({
    clientRequestId: randomUUID(),
    fileName: 'Brochure.pdf',
    ...query,
  });
  return app.inject({
    method: 'POST',
    url: `/projects/${projectId}/whatsapp/conversations/${conversationId}/media?${q}`,
    headers: {
      ...(token ? asSession(token) : internal()),
      'content-type': contentType,
    },
    payload: body,
  });
};
const sent = (r: Awaited<ReturnType<typeof post>>) => waSendResponse.parse(r.json());

describe('POST /projects/:projectId/whatsapp/conversations/:conversationId/media', () => {
  it('a client user sends a document on its own chat: one pending row, one audit row without the name or caption', async () => {
    const res = await post(w.a.projectId, w.a.conversationId, clientA, PDF, {
      fileName: 'Private brochure.pdf',
      caption: 'Hush hush',
    });
    expect(res.statusCode, res.body).toBe(200);
    const out = sent(res);
    expect(out.duplicate).toBe(false);
    const row = await raw.query<{ type: string; text: string; origin: string }>(
      'select type, text, origin from wa_messages where id = $1',
      [out.messageId],
    );
    expect(row.rows[0]).toMatchObject({ type: 'document', text: 'Hush hush', origin: 'crm' });
    const audits = await raw.query<{ meta: unknown; actor_kind: string }>(
      `select meta, actor_kind from audit_log where action = 'whatsapp.message_sent' and entity_id = $1`,
      [out.messageId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]?.actor_kind).toBe('client');
    expect(JSON.stringify(audits.rows)).not.toMatch(/Private|Hush|brochure/i);
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('staff send on any client project', async () => {
    // A repeated request id is one message: covered on the service (the route's audit assertion counts a repeat as zero).
    const res = await post(w.b.projectId, w.b.conversationId, manager, PNG);
    expect(res.statusCode, res.body).toBe(200);
    expect(sent(res).duplicate).toBe(false);
  });

  it('a client of another project gets the same 404 as an unknown chat; nothing is stored', async () => {
    const before = await raw.query<{ n: string }>(
      `select count(*) as n from wa_messages where conversation_id = $1 and origin = 'crm'`,
      [w.b.conversationId],
    );
    const foreign = await post(w.b.projectId, w.b.conversationId, clientA, PDF);
    const unknown = await post(w.a.projectId, randomUUID(), clientA, PDF);
    expect(foreign.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(foreign.json()).toEqual(unknown.json());
    // A swapped pair: A's chat id under B's project.
    expect((await post(w.b.projectId, w.a.conversationId, clientB, PDF)).statusCode).toBe(404);
    const after = await raw.query<{ n: string }>(
      `select count(*) as n from wa_messages where conversation_id = $1 and origin = 'crm'`,
      [w.b.conversationId],
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });

  it('a signed-out caller gets 401', async () => {
    expect((await post(w.a.projectId, w.a.conversationId, null, PDF)).statusCode).toBe(401);
  });

  it('refuses what the bytes say is not allowed, whatever the name says (422 with the reason)', async () => {
    const exe = await post(w.a.projectId, w.a.conversationId, clientA, EXE, { fileName: 'a.pdf' });
    expect(exe.statusCode).toBe(422);
    expect(exe.json().error.details).toMatchObject({ field: 'file', reason: 'type_not_allowed' });
    const empty = await post(w.a.projectId, w.a.conversationId, clientA, Buffer.alloc(0));
    expect(empty.statusCode).toBe(422);
  });

  it('takes a 16 MB file on this route and refuses more than that (the body limit is per route)', async () => {
    const MB16 = 16 * 1024 * 1024;
    const ok = await post(
      w.a.projectId,
      w.a.conversationId,
      clientA,
      Buffer.concat([DOCX, Buffer.alloc(MB16 - DOCX.length, 0)]),
    );
    // The padding sits after the zip's end record, so this is not a valid Office file: refused by type, not by size.
    expect(ok.statusCode).toBe(422);
    expect(ok.json().error.details.reason).toBe('type_not_allowed');
    const big = await post(
      w.a.projectId,
      w.a.conversationId,
      clientA,
      Buffer.concat([PDF, Buffer.alloc(MB16 + 2048, 1)]),
    );
    // The framework's too-large error is shown as a validation error (plugin.ts); the handler never ran.
    expect(big.statusCode).toBe(422);
    expect(big.json()).toEqual({ error: { code: 'VALIDATION' } });
    // The small default limit of every other route is untouched: a big JSON body is still refused.
    const json = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/whatsapp/conversations/${w.a.conversationId}/messages`,
      headers: { ...asSession(clientA), 'content-type': 'application/json' },
      payload: JSON.stringify({ text: 'x'.repeat(300 * 1024), clientRequestId: randomUUID() }),
    });
    expect(json.statusCode).toBe(422);
  });

  it('refuses a JSON body and a missing or bad query on this route', async () => {
    const json = await post(
      w.a.projectId,
      w.a.conversationId,
      clientA,
      '{"a":1}',
      {},
      'application/json',
    );
    expect([400, 415, 422]).toContain(json.statusCode);
    const noName = await app.inject({
      method: 'POST',
      url: `/projects/${w.a.projectId}/whatsapp/conversations/${w.a.conversationId}/media?clientRequestId=${randomUUID()}`,
      headers: { ...asSession(clientA), 'content-type': 'application/octet-stream' },
      payload: PDF,
    });
    expect(noName.statusCode).toBe(422);
    const bigCaption = await post(w.a.projectId, w.a.conversationId, clientA, PDF, {
      caption: 'c'.repeat(1025),
    });
    expect(bigCaption.statusCode).toBe(422);
  });

  it('a closed window is a CONFLICT with the reason', async () => {
    await raw.query(
      `update wa_conversations set last_inbound_at = now() - interval '25 hours' where id = $1`,
      [w.a.conversationId],
    );
    const res = await post(w.a.projectId, w.a.conversationId, clientA, PDF);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.details).toMatchObject({ reason: 'window_closed' });
  });
});
