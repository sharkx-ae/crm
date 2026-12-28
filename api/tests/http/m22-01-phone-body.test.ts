import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { httpPlugin, serverOptions } from '../../src/lib/http/plugin.ts';
import { defineRoute, type ResolvedSession, routeSpecs } from '../../src/lib/http/route.ts';
import { hit, rateKey, rules } from '../../src/lib/rate-limit/index.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { resolveSession } from '../../src/modules/auth/index.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { testEnv } from '../helpers/env.ts';
import { PDF } from '../helpers/files.ts';
import { buildTestApp, freshIp, internal, seedUser, signIn } from '../helpers/http.ts';
import { listen, type RawRequest, rawRequest } from '../helpers/raw-http.ts';

// M22-01: a phone request is refused for its session or its address before its body is read. Real server, real
// sockets: the head is sent, then only a part of the body (or as much as the server will take).
const raw = rawClient();
let app: FastifyInstance;
let w: World;
let port: number;
let sockets: Awaited<ReturnType<typeof listen>>['sockets'];
let manager: string;
let pending: string;
let ended: string;
let resolved = 0;
let mail: Awaited<ReturnType<typeof buildTestApp>>['mail'];

beforeAll(async () => {
  await raw.connect();
  const built = await buildTestApp({
    resolveSession: (token, now) => {
      resolved += 1;
      return resolveSession(token, now);
    },
  });
  app = built.app;
  mail = built.mail;
  w = await seedWorld();
  const person = async () => (await seedUser({ role: 'manager' })).email;
  manager = (await signIn(app, built.mail, await person())).token;
  ended = (await signIn(app, built.mail, await person())).token;
  await app.inject({
    method: 'POST',
    url: '/m/v1/auth/logout',
    headers: { authorization: `Bearer ${ended}` },
    remoteAddress: freshIp(),
  });
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: await person(), password: 'Correct-horse-1234' },
    headers: internal({ 'x-client-ip': freshIp() }),
  });
  pending = login.json().sessionToken as string;
  await raw.query(
    `update wa_conversations set last_inbound_at = now() - interval '1 minute', last_message_at = now() where id = $1`,
    [w.a.conversationId],
  );
  await raw.query(
    `update wa_numbers set health = 'connected', health_reason = null where project_id = $1`,
    [w.a.projectId],
  );
  ({ port, sockets } = await listen(app));
});
afterAll(async () => {
  app.server.closeAllConnections();
  await app.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const MB = 1024 * 1024;
/** What the server may take in before it answers: the head plus a socket buffer or two, nowhere near a file. */
const SMALL = 512 * 1024;

type Upload = { name: string; path: () => string; length: number; file: Buffer };
const uploads: Upload[] = [
  {
    name: 'WhatsApp file',
    path: () =>
      `/m/v1/projects/${w.a.projectId}/whatsapp/conversations/${w.a.conversationId}/media` +
      `?clientRequestId=${randomUUID()}&fileName=Brochure.pdf`,
    length: 16 * MB,
    file: PDF,
  },
  {
    name: 'lead import',
    path: () => `/m/v1/projects/${w.a.projectId}/csv-imports`,
    length: 5 * MB,
    file: Buffer.from('name,email\nAda,ada@test.local\n'),
  },
];

const bearer = (token: string | null) =>
  token ? { authorization: `Bearer ${token}` } : ({} as Record<string, string>);
/** Its own address (one trusted hop, as behind the edge), so tests never share a limit. */
const from = (ip = freshIp()) => ({ 'x-forwarded-for': ip });
const bytes = (type = 'application/octet-stream') => ({ 'content-type': type });
const upload = (u: Upload, headers: Record<string, string>, more: Partial<RawRequest> = {}) =>
  rawRequest(port, {
    method: 'POST',
    path: u.path(),
    headers: { ...bytes(), ...from(), ...headers },
    length: u.length,
    flood: true,
    ...more,
  });
const taken = () => sockets.at(-1)?.bytesRead ?? Number.POSITIVE_INFINITY;
const hitsOf = async (ip: string) => {
  const res = await raw.query('select count from rate_limits where key = $1', [
    rateKey('mobile-address', ip),
  ]);
  return Number(res.rows[0]?.count ?? 0);
};

describe.each(uploads)('M22-01: the upload of a $name', (u) => {
  const callers = () =>
    [
      ['no session', null, undefined],
      ['an unknown token', 'A'.repeat(43), undefined],
      ['an ended session', ended, undefined],
      ['a half-signed-in session', pending, { stage: 'pending_2fa' }],
    ] as const;

  it('is refused before the body is read without a full session', async () => {
    for (const [who, token, details] of callers()) {
      const res = await upload(u, bearer(token));
      expect([who, res?.status, res?.closed]).toEqual([who, 401, true]);
      expect(JSON.parse(res?.body ?? '{}')).toEqual({
        error: { code: 'UNAUTHENTICATED', ...(details ? { details } : {}) },
      });
      expect(res?.headers).toMatchObject({ 'cache-control': 'no-store', connection: 'close' });
      expect(res?.headers['x-request-id']).toBeTruthy();
      expect(taken()).toBeLessThan(SMALL);
    }
  });

  it('answers a client that sent only a little and waits', async () => {
    for (const more of [
      { send: Buffer.alloc(100) },
      // the server itself answers 100 Continue first
      { headers: { ...bytes(), ...from(), expect: '100-continue' } },
      // no length announced
      { length: undefined, chunked: true, send: `3\r\nabc\r\n` },
      // a type no parser takes: the session still comes first
      { headers: { ...bytes('application/pdf'), ...from() }, send: 'x' },
      // over the limit of the route: the session still comes first
      { length: 100 * MB },
    ] satisfies Partial<RawRequest>[]) {
      const res = await upload(u, {}, { flood: false, ...more });
      expect([res?.status, res?.closed]).toEqual([401, true]);
      expect(taken()).toBeLessThan(SMALL);
    }
  });

  it('is refused before the body is read over the address limit', async () => {
    const ip = freshIp();
    await withSystem(null, async (tx) => {
      for (let i = 0; i < rules.mobileAddress.limit; i++) {
        await hit(tx, rateKey('mobile-address', ip), rules.mobileAddress);
      }
    });
    const before = resolved;
    const res = await upload(u, { ...bearer(manager), ...from(ip) });
    expect([res?.status, res?.closed]).toEqual([429, true]);
    expect(Number(res?.headers['retry-after'])).toBeGreaterThan(0);
    expect(res?.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res?.body ?? '{}').error.code).toBe('RATE_LIMITED');
    expect(taken()).toBeLessThan(SMALL);
    expect(resolved).toBe(before); // the token was never looked up
  });

  it('works with a session: charged once, resolved once', async () => {
    const ip = freshIp();
    const before = resolved;
    const res = await upload(
      u,
      { ...bearer(manager), ...from(ip) },
      {
        length: u.file.length,
        send: u.file,
        flood: false,
      },
    );
    expect([res?.status, res?.body]).toEqual([200, expect.any(String)]);
    expect(resolved - before).toBe(1);
    expect(await hitsOf(ip)).toBe(1);
  });
});

// The services trust the session they get (they do not read it again in their transaction), so who is asking must still
// be true when the body has arrived, which can take up to a minute.
describe.each(uploads)('M22-01: access that ends while a $name is on its way', (u) => {
  const written = async () =>
    Number(
      (
        await raw.query(
          `select (select count(*) from wa_messages where project_id = $1 and direction = 'out')
                + (select count(*) from csv_imports where project_id = $1)
                + (select count(*) from audit_log where project_id = $1) as n`,
          [w.a.projectId],
        )
      ).rows[0].n,
    );
  /** The head and one byte, then `meanwhile`, then the rest a good second later. */
  const slowly = async (meanwhile: (userId: string) => Promise<unknown>) => {
    const user = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(app, mail, user.email);
    const [ip, before, looks] = [freshIp(), await written(), resolved];
    const later = (async () => {
      await vi.waitFor(() => expect(resolved).toBe(looks + 1));
      await meanwhile(user.id);
      await new Promise((r) => setTimeout(r, 1200));
      return u.file.subarray(1);
    })();
    const res = await upload(
      u,
      { ...bearer(token), ...from(ip) },
      { length: u.file.length, send: u.file.subarray(0, 1), later, flood: false },
    );
    return {
      status: res?.status,
      code: JSON.parse(res?.body ?? '{}').error?.code,
      rows: (await written()) - before,
      looks: resolved - looks,
      charged: await hitsOf(ip),
    };
  };
  const refused = { rows: 0, looks: 2, charged: 1 };

  it('session ended, or person disabled: 401 and nothing is written', async () => {
    const unauthenticated = { ...refused, status: 401, code: 'UNAUTHENTICATED' };
    expect(
      await slowly((id) => raw.query('delete from sessions where user_id = $1', [id])),
    ).toEqual(unauthenticated);
    expect(
      await slowly((id) => raw.query(`update users set status = 'disabled' where id = $1`, [id])),
    ).toEqual(unauthenticated);
  });

  it('removed from the project: 404 and nothing is written', async () => {
    expect(
      await slowly((id) => raw.query('delete from project_members where user_id = $1', [id])),
    ).toEqual({ ...refused, status: 404, code: 'NOT_FOUND' });
  });

  it('nothing changed: the slow file is taken, and the address is charged once', async () => {
    expect(await slowly(async () => {})).toMatchObject({ status: 200, looks: 2, charged: 1 });
  });
});

describe('M22-01: every phone route that takes a body', () => {
  const guarded = () =>
    [...routeSpecs.values()].filter(
      (s) =>
        s.channel === 'mobile' &&
        s.method !== 'GET' &&
        (s.access === 'pending' || s.access === 'session'),
    );

  it('refuses before parsing it', async () => {
    const routes = guarded();
    for (const must of ['/csv-imports', '/media']) {
      expect(routes.some((s) => s.url.endsWith(must))).toBe(true);
    }
    expect(routes.length).toBeGreaterThan(20);
    for (const s of routes) {
      // Half a JSON document: a route that parsed it would answer nothing (still waiting) or 422.
      const res = await rawRequest(port, {
        method: s.method,
        path: s.url.replace(/:\w+/g, () => randomUUID()),
        headers: { ...bytes('application/json'), ...from() },
        length: 100_000,
        send: '{"a":',
      });
      expect([s.method, s.url, res?.status]).toEqual([s.method, s.url, 401]);
    }
  });

  it('keeps the connection of a request without a body', async () => {
    const res = await rawRequest(port, { method: 'GET', path: '/m/v1/me', headers: from() });
    expect([res?.status, res?.headers.connection, res?.closed]).toEqual([401, 'keep-alive', false]);
  });

  it('refuses in the handler if the check before the body did not run', async () => {
    const bare = Fastify(serverOptions(testEnv()));
    const person = { sessionId: 's', userId: 'u', stage: 'active' } as ResolvedSession;
    await bare.register(httpPlugin, { env: testEnv(), resolveSession: async () => person });
    bare.addHook('onRoute', (route) => {
      route.onRequest = undefined;
    });
    let ran = false;
    defineRoute(
      bare,
      {
        method: 'GET',
        url: '/m/v1/test-without-hook',
        channel: 'mobile',
        access: 'session',
        action: 'self',
        response: z.object({}),
      },
      async () => {
        ran = true;
        return {};
      },
    );
    const res = await bare.inject({
      url: '/m/v1/test-without-hook',
      headers: { authorization: 'Bearer anything' },
    });
    routeSpecs.delete('GET /m/v1/test-without-hook');
    await bare.close();
    expect([res.statusCode, ran]).toEqual([401, false]);
  });
});
