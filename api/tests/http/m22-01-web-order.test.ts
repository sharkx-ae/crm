import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { seedWorld, type World } from '../helpers/db.ts';
import { INTERNAL_TOKEN } from '../helpers/env.ts';
import { asSession, buildTestApp, internal, seedUser, signIn } from '../helpers/http.ts';
import { listen, type RawRequest, rawRequest } from '../helpers/raw-http.ts';

// M22-01 changed when a PHONE route refuses. This pins the order of refusals of the WEB routes, which must not have
// moved: internal token, then the body is read (size, type, JSON), then the session, then the input, then can().
let app: FastifyInstance;
let w: World;
let port: number;
let client: string;
let pending: string;
let manager: string;

beforeAll(async () => {
  const built = await buildTestApp();
  app = built.app;
  w = await seedWorld();
  const person = async (role: 'client' | 'manager', projectId?: string) =>
    (await seedUser({ role, ...(projectId ? { projectId } : {}) })).email;
  client = (await signIn(app, built.mail, await person('client', w.a.projectId))).token;
  manager = (await signIn(app, built.mail, await person('manager'))).token;
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: await person('manager'), password: 'Correct-horse-1234' },
    headers: internal({ 'x-client-ip': '10.9.9.9' }),
  });
  pending = login.json().sessionToken as string;
  port = (await listen(app)).port;
});
afterAll(async () => {
  await app.close();
  setEmailTransport(undefined);
  await getPool().end();
});

const csv = (projectId: string) => `/projects/${projectId}/csv-imports`;
const media = (projectId: string) =>
  `/projects/${projectId}/whatsapp/conversations/${randomUUID()}/media?clientRequestId=${randomUUID()}&fileName=a.pdf`;
const message = (projectId: string) =>
  `/projects/${projectId}/whatsapp/conversations/${randomUUID()}/messages`;

const MB = 1024 * 1024;
const who: Record<string, Record<string, string>> = {
  internal: { 'x-internal-token': INTERNAL_TOKEN },
  unknown: { 'x-internal-token': INTERNAL_TOKEN, 'x-session-token': 'A'.repeat(43) },
};

/** Sends the whole body and returns what a caller sees. */
const ask = async (r: RawRequest) => {
  const res = await rawRequest(port, r);
  if (!res) throw new Error('no answer');
  return {
    status: res.status,
    body: JSON.parse(res.body),
    cache: res.headers['cache-control'],
  };
};
const post = (path: string, headers: Record<string, string>, type: string, body: Buffer | string) =>
  ask({
    method: 'POST',
    path,
    headers: { ...headers, 'content-type': type },
    length: Buffer.byteLength(body),
    send: body,
  });

const no = (status: number, code: string, details?: object) => ({
  status,
  body: { error: { code, ...(details ? { details } : {}) } },
  cache: 'no-store',
});

describe('M22-01: the web routes refuse in the same order as before', () => {
  it('without the internal token: 404, whatever the body is', async () => {
    const big = Buffer.alloc(6 * MB);
    for (const path of [csv(w.a.projectId), media(w.a.projectId)]) {
      expect(await post(path, {}, 'application/octet-stream', big)).toMatchObject({
        status: 404,
        body: { error: { code: 'NOT_FOUND' } },
      });
    }
    expect(await post(message(w.a.projectId), {}, 'application/json', '{broken')).toMatchObject({
      status: 404,
    });
  });

  it('the body is judged before the session: too large, broken or unknown type', async () => {
    for (const headers of [who.internal, who.unknown] as Record<string, string>[]) {
      expect(
        await ask({
          method: 'POST',
          path: csv(w.a.projectId),
          headers: { ...headers, 'content-type': 'application/octet-stream' },
          length: 6 * MB,
        }),
      ).toEqual(no(422, 'VALIDATION', { reason: 'file_too_large' }));
      expect(
        await ask({
          method: 'POST',
          path: media(w.a.projectId),
          headers: { ...headers, 'content-type': 'application/octet-stream' },
          length: 17 * MB,
        }),
      ).toEqual(no(422, 'VALIDATION'));
      expect(await post(message(w.a.projectId), headers, 'application/json', '{broken')).toEqual(
        no(422, 'VALIDATION'),
      );
      expect(await post(csv(w.a.projectId), headers, 'application/pdf', 'x')).toEqual(
        no(422, 'VALIDATION'),
      );
      // a good body: only now the session is asked
      expect(await post(csv(w.a.projectId), headers, 'application/octet-stream', 'x')).toEqual(
        no(401, 'UNAUTHENTICATED'),
      );
    }
  });

  it('a web upload reads its body before it answers a caller without a session', async () => {
    for (const path of [csv(w.a.projectId), media(w.a.projectId)]) {
      const res = await rawRequest(port, {
        method: 'POST',
        path,
        headers: { ...who.internal, 'content-type': 'application/octet-stream' },
        length: 2 * MB,
        send: Buffer.alloc(1024),
        waitMs: 700,
      });
      expect(res).toBeNull();
    }
  });

  it('a half-signed-in session: 401 with its stage, before the input', async () => {
    expect(
      await post(message(w.a.projectId), asSession(pending), 'application/json', '{}'),
    ).toEqual(no(401, 'UNAUTHENTICATED', { stage: 'pending_2fa' }));
  });

  it('a session: input before permission, then 404 or 403', async () => {
    const bad = await post(message(w.b.projectId), asSession(client), 'application/json', '{}');
    expect(bad.status).toBe(422);
    const good = JSON.stringify({ clientRequestId: randomUUID(), text: 'Hello' });
    expect(await post(message(w.b.projectId), asSession(client), 'application/json', good)).toEqual(
      no(404, 'NOT_FOUND'),
    );
    expect(
      await post(csv(w.b.projectId), asSession(client), 'application/octet-stream', 'x'),
    ).toEqual(no(404, 'NOT_FOUND'));
    // and a web route is never capped per address, so nothing of the phone's limit reaches it
    expect(
      await post(csv(randomUUID()), asSession(manager), 'application/octet-stream', 'x'),
    ).not.toMatchObject({ status: 429 });
  });
});
