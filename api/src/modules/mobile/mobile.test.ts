import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rawClient } from '../../../tests/helpers/db.ts';
import * as files from '../../../tests/helpers/files.ts';
import {
  asSession,
  buildTestApp,
  freshIp,
  internal,
  lastCode,
  type Mail,
  PASSWORD,
  SUPER_EMAIL,
  seedUser,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { defineRoute, routeSpecs } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { conversionCases } from './conversion-cases.ts';
import { projectSettingsCases } from './project-settings-cases.ts';
import { setupCases } from './setup-cases.ts';
import { stagesAuditCases } from './stages-audit-cases.ts';
import { usersCases } from './users-cases.ts';

// The lists below hold the routes up to M19 S1; a newer file of routes keeps its own cases beside it.
const CASES = [usersCases, projectSettingsCases, conversionCases, stagesAuditCases, setupCases];
const NARROWER_RESPONSE = new Set(CASES.flatMap((c) => c.narrowerResponse));

// M2 + M3: the phone's /m/v1 group. Real Postgres and the real services; the app is the same one web talks to.
const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let mail: Mail;
let project: string; // the client project the client user belongs to
let other: string; // another client project
let leadId: string;
let otherLeadId: string;
let staff: string; // bearer token of the super admin
let client: string; // bearer token of a client user of `project`
const db = rawClient();
const touched = new Set<string>(); // `METHOD /m/v1/path/:id` of every mobile route requested here

const bearer = (token: string, extra: Record<string, string> = {}) => ({
  authorization: `Bearer ${token}`,
  ...extra,
});
const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  o: { token?: string; body?: unknown; headers?: Record<string, string>; ip?: string } = {},
) => {
  noteRoute(method, url);
  return app.inject({
    method,
    url,
    payload: o.body as object | Buffer | undefined,
    headers: { ...(o.token ? bearer(o.token) : {}), ...o.headers },
    remoteAddress: o.ip ?? freshIp(),
  });
};

// Which registered route a request hit: the pattern whose :params match the path (a route is `METHOD /m/v1/a/:x/b`).
function noteRoute(method: string, url: string): void {
  const path = url.split('?')[0] ?? '';
  for (const key of routeSpecs.keys()) {
    const [m, pattern] = key.split(' ') as [string, string];
    if (m !== method) continue;
    const re = new RegExp(`^${pattern.replace(/:[A-Za-z]+/g, '[^/]+')}$`);
    if (re.test(path)) touched.add(key);
  }
}

/** The whole sign-in through the phone's routes only: login → emailed code → active session. */
async function mobileSignIn(email: string, password = PASSWORD, trust = false) {
  const login = await call('POST', '/m/v1/auth/login', { body: { email, password } });
  expect(login.statusCode).toBe(200);
  const pending = login.json();
  const verify = await call('POST', '/m/v1/auth/code/verify', {
    token: pending.sessionToken,
    body: { code: lastCode(mail, email), trustDevice: trust },
  });
  expect(verify.statusCode, verify.body).toBe(200);
  return { pending, active: verify.json() };
}

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp();
  app = built.app;
  mail = built.mail;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  const idOf = (key: string) =>
    rows.find((r) => r.name === CLIENTS.find((c) => c.key === key)?.name)?.id as string;
  project = idOf('lum');
  other = idOf('prl');
  const lead = (p: string) =>
    db.query<{ id: string }>(
      'select id from leads where project_id = $1 and is_test = false order by created_at desc limit 1',
      [p],
    );
  leadId = (await lead(project)).rows[0]?.id as string;
  otherLeadId = (await lead(other)).rows[0]?.id as string;
  await signInSuperAdmin(app, built.mail); // sets a known password on the single super admin
  staff = (await mobileSignIn(SUPER_EMAIL)).active.sessionToken;
  const user = await seedUser({ role: 'client', projectId: project });
  client = (await mobileSignIn(user.email)).active.sessionToken;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('sign-in through /m/v1 (same service as web)', () => {
  it('login → code → me → logout, with no internal token anywhere', async () => {
    const u = await seedUser();
    const { pending, active } = await mobileSignIn(u.email);
    expect(pending).toMatchObject({ stage: 'pending_2fa' });
    expect(active).toMatchObject({ stage: 'active', me: { userId: u.id, role: 'manager' } });
    expect(active.sessionToken).not.toBe(pending.sessionToken);

    // the pending token was rotated away; the active one reads /me
    expect((await call('GET', '/m/v1/me', { token: pending.sessionToken })).statusCode).toBe(401);
    const me = await call('GET', '/m/v1/me', { token: active.sessionToken });
    expect(me.json()).toMatchObject({ stage: 'active', email: u.email });

    expect(
      (await call('POST', '/m/v1/auth/logout', { token: active.sessionToken, body: {} }))
        .statusCode,
    ).toBe(200);
    expect((await call('GET', '/m/v1/me', { token: active.sessionToken })).statusCode).toBe(401);
  });

  it('a pending session reads /me (to show the masked email) but nothing else', async () => {
    const u = await seedUser();
    const login = await call('POST', '/m/v1/auth/login', {
      body: { email: u.email, password: PASSWORD },
    });
    const token = login.json().sessionToken as string;
    expect((await call('GET', '/m/v1/me', { token })).json()).toMatchObject({
      stage: 'pending_2fa',
    });
    const res = await call('GET', `/m/v1/leads?projectId=${project}`, { token });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
  });

  it('a new code can be asked for from the code step, and is emailed once', async () => {
    const u = await seedUser();
    const login = await call('POST', '/m/v1/auth/login', {
      body: { email: u.email, password: PASSWORD },
    });
    const before = mail.sent.length;
    const res = await call('POST', '/m/v1/auth/code/send', {
      token: login.json().sessionToken,
      body: {},
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().maskedEmail).toMatch(/•••@/);
    expect(mail.sent.length).toBe(before + 1);
  });

  it('a trusted device skips the emailed code, carried in x-device-token', async () => {
    const u = await seedUser();
    const { active } = await mobileSignIn(u.email, PASSWORD, true);
    expect(active.deviceToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const again = await call('POST', '/m/v1/auth/login', {
      body: { email: u.email, password: PASSWORD },
      headers: { 'x-device-token': active.deviceToken },
    });
    expect(again.json()).toMatchObject({ stage: 'active', me: { userId: u.id } });
    // a wrong password still fails: the device only replaces the code
    const bad = await call('POST', '/m/v1/auth/login', {
      body: { email: u.email, password: 'Wrong-password-123' },
      headers: { 'x-device-token': active.deviceToken },
    });
    expect(bad.statusCode).toBe(401);
  });

  it('a wrong password and an unknown email give the same 401', async () => {
    const u = await seedUser();
    const wrong = await call('POST', '/m/v1/auth/login', {
      body: { email: u.email, password: 'Wrong-password-123' },
    });
    const unknown = await call('POST', '/m/v1/auth/login', {
      body: { email: `nobody-${freshIp()}@test.local`, password: 'Wrong-password-123' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('a mobile login does not trust a forged x-client-ip: the rate limit sees the socket', async () => {
    const ip = freshIp();
    let last = 0;
    // 25 is the address-only cap (rules.loginIp). Each email is new, so only the address bucket can trip.
    for (let i = 0; i < 26; i++) {
      const res = await call('POST', '/m/v1/auth/login', {
        body: { email: `stuffing-${i}-${ip}@test.local`, password: 'Wrong-password-123' },
        headers: { 'x-client-ip': freshIp() },
        ip,
      });
      last = res.statusCode;
    }
    expect(last).toBe(429);
  }, 60_000);
});

describe('M7.1: a per-address cap on every signed-in phone route', () => {
  it('counts bad tokens too, trips after 600 in a minute, and spares another address', async () => {
    const ip = freshIp();
    const limit = 600;
    // Direct hits are quicker than 600 http calls: fill the bucket, then ask once through the route.
    const key = rateKey('mobile-address', ip);
    await withSystem(null, async (tx) => {
      for (let i = 0; i < limit; i++) await hit(tx, key, rules.mobileAddress);
    });
    const blocked = await call('GET', '/m/v1/me', { token: 'not-a-real-token', ip });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    const other = await call('GET', '/m/v1/me', { token: 'not-a-real-token', ip: freshIp() });
    expect(other.statusCode).toBe(401);
  }, 60_000);

  it('ignores a forged x-client-ip: only the socket address is counted', async () => {
    const ip = freshIp();
    await withSystem(null, async (tx) => {
      for (let i = 0; i < 600; i++)
        await hit(tx, rateKey('mobile-address', ip), rules.mobileAddress);
    });
    const res = await call('GET', '/m/v1/me', {
      token: 'x',
      ip,
      headers: { 'x-client-ip': freshIp() },
    });
    expect(res.statusCode).toBe(429);
  }, 60_000);
});

describe('the channel guard', () => {
  it('there is no sign-in without a password: the old dev-login route does not exist (M21 S1)', async () => {
    expect(routeSpecs.has('POST /m/v1/auth/dev-login')).toBe(false);
    const res = await call('POST', '/m/v1/auth/dev-login', { body: { as: 'client' } });
    expect(res.statusCode).toBe(404);
  });

  it('a mobile route needs a bearer: none is 401, an unknown path is still 404', async () => {
    expect((await call('GET', `/m/v1/leads?projectId=${project}`)).statusCode).toBe(401);
    expect((await call('GET', '/m/v1/nothing', { token: staff })).statusCode).toBe(404);
  });

  it('a web route is invisible without the internal token, even with a valid bearer', async () => {
    const res = await call('GET', `/leads?projectId=${project}`, { token: staff });
    expect(res.statusCode).toBe(404);
  });

  it('a bearer does not work on a web route, and x-session-token does not work on a mobile one', async () => {
    const web = await app.inject({
      method: 'GET',
      url: `/leads?projectId=${project}`,
      headers: internal({ authorization: `Bearer ${staff}` }),
    });
    expect(web.statusCode).toBe(401);
    const mobile = await call('GET', `/m/v1/leads?projectId=${project}`, {
      headers: asSession(staff),
    });
    expect(mobile.statusCode).toBe(401);
  });

  it('every response is no-store', async () => {
    const res = await call('GET', '/m/v1/me', { token: staff });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('every phone route answers no-store, asked without a session and asked with one (M22-03)', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    // A session of its own, so asking the routes cannot end the one the other tests use.
    const spare = (
      await mobileSignIn((await seedUser({ role: 'client', projectId: project })).email)
    ).active.sessionToken;
    const asked: string[] = [];
    for (const [key, spec] of routeSpecs) {
      if (spec.channel !== 'mobile') continue;
      const [method, pattern] = key.split(' ') as [string, string];
      const url = pattern.replace(/:[A-Za-z]+/g, id);
      for (const token of [undefined, spare]) {
        if (token && key === 'POST /m/v1/auth/logout') continue; // it would end the session the next routes use
        const res = await app.inject({
          method: method as 'GET',
          url,
          headers: token ? bearer(token) : {},
          remoteAddress: freshIp(),
        });
        expect(res.headers['cache-control'], `${key} ${token ? 'with' : 'without'} a session`).toBe(
          'no-store',
        );
      }
      asked.push(key);
    }
    // Not an empty loop: the table of routes is the one the coverage check below reads.
    expect(asked.length).toBeGreaterThan(50);
  });

  it('defineRoute refuses a mobile url outside /m/v1 and a web url inside it', () => {
    const fake = {} as FastifyInstance;
    const ok = { method: 'GET', access: 'anon', response: {} } as const;
    const bad = (url: string, channel?: 'mobile') => () =>
      defineRoute(fake, { ...ok, url, channel } as never, async () => ({}));
    expect(bad('/leads', 'mobile')).toThrow('/m/v1/');
    expect(bad('/m/v1/leads')).toThrow('/m/v1/');
    expect(() =>
      defineRoute(
        fake,
        { ...ok, url: '/m/v1/x', channel: 'mobile', access: 'public' } as never,
        async () => ({}),
      ),
    ).toThrow('never public');
  });
});

describe('a client user on the phone', () => {
  it('lists its own client project with the client allowlist (the owner since R16, never the stage)', async () => {
    const res = await call('GET', `/m/v1/leads?projectId=${project}&limit=10`, { token: client });
    expect(res.statusCode).toBe(200);
    const page = res.json();
    expect(page.view).toBe('client');
    expect(page.rows.length).toBeGreaterThan(0);
    for (const row of page.rows) {
      expect(Object.keys(row)).toContain('ownerId');
      expect(Object.keys(row)).toContain('ownerName');
      expect(Object.keys(row)).not.toContain('stage');
    }
    expect(page.counts.all).toBeGreaterThan(0);
  });

  it("cannot read, count or touch another client project's leads (404, never data)", async () => {
    const list = await call('GET', `/m/v1/leads?projectId=${other}`, { token: client });
    const detail = await call('GET', `/m/v1/leads/${otherLeadId}?projectId=${other}`, {
      token: client,
    });
    const mark = await call('POST', `/m/v1/leads/${otherLeadId}/status`, {
      token: client,
      body: { projectId: other, to: 'mql' },
    });
    const options = await call('GET', '/m/v1/projects/options', { token: client });
    expect([list.statusCode, detail.statusCode, mark.statusCode]).toEqual([404, 404, 404]);
    for (const res of [list, detail, mark]) {
      expect(res.json()).toEqual({ error: { code: 'NOT_FOUND' } });
    }
    // a lead id from the other project asked through its own project id is also not found
    const wrongPair = await call('GET', `/m/v1/leads/${otherLeadId}?projectId=${project}`, {
      token: client,
    });
    expect(wrongPair.statusCode).toBe(404);
    expect(options.json().options.map((o: { id: string }) => o.id)).toEqual([project]);
  });

  it('cannot assign or take notes on another client project either (404, not 403)', async () => {
    const assign = await call('POST', `/m/v1/leads/${otherLeadId}/assign`, {
      token: client,
      body: { projectId: other, ownerId: null },
    });
    const notes = await call('GET', `/m/v1/leads/${otherLeadId}/notes?projectId=${other}`, {
      token: client,
    });
    const addNote = await call('POST', `/m/v1/leads/${otherLeadId}/notes`, {
      token: client,
      body: { projectId: other, text: 'x' },
    });
    expect([assign.statusCode, notes.statusCode, addNote.statusCode]).toEqual([404, 404, 404]);
  });

  it('reads a lead detail in the client shape and marks it MQL (and the audit row is written once)', async () => {
    const detail = await call('GET', `/m/v1/leads/${leadId}?projectId=${project}`, {
      token: client,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().view).toBe('client');
    expect(Object.keys(detail.json())).not.toContain('timeline');
    expect(detail.json().qualification.reasons.length).toBeGreaterThan(0);

    const mark = await call('POST', `/m/v1/leads/${leadId}/status`, {
      token: client,
      body: { projectId: project, to: 'mql' },
    });
    expect(mark.statusCode).toBe(200);
    expect(mark.json()).toMatchObject({ view: 'client', lead: { id: leadId, status: 'mql' } });
  });

  it('marking Not qualified needs a reason from the project, and accepts one', async () => {
    const reasons = (
      await call('GET', `/m/v1/leads/${leadId}?projectId=${project}`, { token: client })
    ).json().qualification.reasons as string[];
    const without = await call('POST', `/m/v1/leads/${leadId}/status`, {
      token: client,
      body: { projectId: project, to: 'not_qualified' },
    });
    expect(without.statusCode).toBe(422);
    const withReason = await call('POST', `/m/v1/leads/${leadId}/status`, {
      token: client,
      body: { projectId: project, to: 'not_qualified', reason: reasons[0] },
    });
    expect(withReason.statusCode).toBe(200);
    expect(withReason.json().lead).toMatchObject({ status: 'not_qualified', reason: reasons[0] });
  });

  it('R16: may assign a lead of its own project, but cannot read or write notes (staff only)', async () => {
    const assign = await call('POST', `/m/v1/leads/${leadId}/assign`, {
      token: client,
      body: { projectId: project, ownerId: null },
    });
    const notes = await call('GET', `/m/v1/leads/${leadId}/notes?projectId=${project}`, {
      token: client,
    });
    const addNote = await call('POST', `/m/v1/leads/${leadId}/notes`, {
      token: client,
      body: { projectId: project, text: 'hello' },
    });
    expect([assign.statusCode, notes.statusCode, addNote.statusCode]).toEqual([200, 403, 403]);
  });
});

describe('staff on the phone', () => {
  it('sees every client project, and the staff shape of a list and a detail', async () => {
    const options = await call('GET', '/m/v1/projects/options', { token: staff });
    expect(options.json().options.length).toBeGreaterThanOrEqual(2);
    const list = await call('GET', `/m/v1/leads?projectId=${project}&limit=10`, { token: staff });
    expect(list.json().view).toBe('staff');
    expect(list.json().owners).toBeDefined();
    const detail = await call('GET', `/m/v1/leads/${leadId}?projectId=${project}`, {
      token: staff,
    });
    expect(detail.json().view).toBe('staff');
    expect(detail.json().owners.length).toBeGreaterThan(0);
  });

  it('pages: page 2 is different from page 1 and the total is the same', async () => {
    const q = (page: number) =>
      call('GET', `/m/v1/leads?projectId=${project}&limit=10&page=${page}`, { token: staff });
    const [a, b] = [(await q(1)).json(), (await q(2)).json()];
    expect(a.total).toBe(b.total);
    expect(a.rows[0].id).not.toBe(b.rows[0]?.id);
  });

  it('assigns an owner and adds a note, each one audited by the route runner', async () => {
    const detail = (
      await call('GET', `/m/v1/leads/${leadId}?projectId=${project}`, { token: staff })
    ).json();
    const owner = detail.owners[0].id as string;
    const assign = await call('POST', `/m/v1/leads/${leadId}/assign`, {
      token: staff,
      body: { projectId: project, ownerId: owner },
    });
    expect(assign.statusCode).toBe(200);
    expect(assign.json().lead.ownerId).toBe(owner);

    const add = await call('POST', `/m/v1/leads/${leadId}/notes`, {
      token: staff,
      body: { projectId: project, text: 'Called, will ring back after 6 pm.' },
    });
    expect(add.statusCode).toBe(200);
    const notes = await call('GET', `/m/v1/leads/${leadId}/notes?projectId=${project}`, {
      token: staff,
    });
    expect(notes.json().notes.map((n: { text: string }) => n.text)).toContain(
      'Called, will ring back after 6 pm.',
    );
  });

  it('a lead that is not in the stated client project is 404 for staff too', async () => {
    const res = await call('GET', `/m/v1/leads/${otherLeadId}?projectId=${project}`, {
      token: staff,
    });
    expect(res.statusCode).toBe(404);
  });
});

// A schema as data: two declarations of the same shape compare equal even when they are separate objects.
const shape = (schema: z.ZodType | undefined) =>
  schema ? z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) : null;

// Mobile routes that have no web twin on purpose (M4: the web has no push).
const PHONE_ONLY = new Set([
  'POST /m/v1/devices',
  'POST /m/v1/devices/remove',
  'GET /m/v1/notification-prefs',
  'PUT /m/v1/notification-prefs',
]);

describe('parity with the web routes (D10)', () => {
  // read when the tests run: the routes are registered by buildApp in beforeAll
  const mobile = () => [...routeSpecs.entries()].filter(([, s]) => s.channel === 'mobile');
  const twin = (label: string) => label.replace(' /m/v1', ' ');
  const sample = {
    body: { projectId: 'P', to: 'mql', ownerId: null, text: 't', kind: 'client' },
    query: { projectId: 'P' },
    params: { id: 'I', projectId: 'P' },
  };
  const want = (spec: { action?: unknown }) =>
    typeof spec.action === 'function'
      ? (spec.action as (i: unknown) => unknown)(sample)
      : spec.action;

  it('registers the mobile routes of the spec, and only under /m/v1', () => {
    expect(
      mobile()
        .map(([l]) => l)
        .sort(),
    ).toEqual(
      [
        'GET /m/v1/contacts',
        'GET /m/v1/contacts/:id',
        'DELETE /m/v1/contacts/:id',
        'GET /m/v1/projects/:projectId/pipeline',
        'POST /m/v1/projects/:projectId/leads/:leadId/stage',
        'GET /m/v1/leads',
        'GET /m/v1/leads/:id',
        'GET /m/v1/leads/:id/notes',
        'GET /m/v1/me',
        'GET /m/v1/notification-prefs',
        'GET /m/v1/projects/:projectId/inbox/chats',
        'GET /m/v1/projects/:projectId/inbox/chats/:conversationId/messages',
        'GET /m/v1/projects/:projectId/inbox/summary',
        'GET /m/v1/projects/:projectId/tasks',
        'POST /m/v1/projects/:projectId/tasks',
        'GET /m/v1/reports/overview',
        'GET /m/v1/reports/breakdown',
        'POST /m/v1/leads/export',
        'POST /m/v1/projects/:projectId/csv-imports',
        'POST /m/v1/projects/:projectId/csv-imports/:uploadId/start',
        'GET /m/v1/projects/:projectId/csv-imports/:uploadId',
        'GET /m/v1/connections',
        'GET /m/v1/projects/:projectId/integrations',
        'POST /m/v1/projects/:projectId/integrations/:platform/disconnect',
        'POST /m/v1/projects/:projectId/integrations/:platform/connect',
        'PUT /m/v1/projects/:projectId/forms/origins',
        'POST /m/v1/projects/:projectId/forms/rotate',
        'GET /m/v1/projects/:projectId/whatsapp/numbers',
        'GET /m/v1/projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
        'DELETE /m/v1/projects/:projectId/whatsapp/numbers/:numberId',
        'POST /m/v1/projects/:projectId/inbox/chats/:conversationId/read',
        'POST /m/v1/projects/:projectId/inbox/chats/:conversationId/star',
        'GET /m/v1/projects/:projectId/whatsapp/messages/:messageId/media',
        'POST /m/v1/projects/:projectId/whatsapp/conversations/:conversationId/lead',
        'POST /m/v1/projects/:projectId/whatsapp/conversations/:conversationId/media',
        'POST /m/v1/projects/:projectId/whatsapp/conversations/:conversationId/messages',
        'POST /m/v1/projects/:projectId/whatsapp/messages/:messageId/retry',
        'POST /m/v1/projects/:projectId/tasks/:id/done',
        'GET /m/v1/projects/options',
        'GET /m/v1/projects',
        'POST /m/v1/projects',
        'GET /m/v1/projects/:id',
        'GET /m/v1/projects/:id/favicon',
        'PATCH /m/v1/projects/:id/details',
        'POST /m/v1/auth/code/send',
        'POST /m/v1/auth/code/verify',
        'POST /m/v1/auth/login',
        'POST /m/v1/devices',
        'POST /m/v1/devices/remove',
        'PUT /m/v1/notification-prefs',
        'POST /m/v1/auth/logout',
        'PATCH /m/v1/leads/:id',
        'DELETE /m/v1/leads/:id',
        'GET /m/v1/tickets',
        'GET /m/v1/tickets/:id',
        'POST /m/v1/tickets',
        'POST /m/v1/tickets/:id/status',
        'POST /m/v1/leads/:id/assign',
        'POST /m/v1/leads/:id/notes',
        'POST /m/v1/leads/:id/status',
        ...CASES.flatMap((c) => c.routes),
      ].sort(),
    );
    for (const [label, spec] of routeSpecs) {
      if (spec.channel !== 'mobile') expect(label, label).not.toContain(' /m/v1');
    }
  });

  it('every mobile route has a web twin with the same access, action, audit and schemas', () => {
    for (const [label, spec] of mobile()) {
      if (PHONE_ONLY.has(label)) continue; // the named exceptions: the web has no push
      const web = routeSpecs.get(twin(label));
      expect(web, `no web twin for ${label}`).toBeDefined();
      if (!web) continue;
      expect(spec.access, label).toBe(web.access);
      expect(want(spec), label).toEqual(want(web));
      expect(spec.audit, label).toEqual(web.audit);
      for (const part of ['response', 'body', 'query', 'params'] as const) {
        if (part === 'response' && NARROWER_RESPONSE.has(label)) continue; // checked in its own file
        const m = (spec as unknown as Record<string, z.ZodType | undefined>)[part];
        const w = (web as unknown as Record<string, z.ZodType | undefined>)[part];
        expect(shape(m), `${label} ${part}`).toEqual(shape(w));
      }
    }
  });
});

describe('M5: inbox, tasks and overview on the phone', () => {
  const inbox = (p: string) => `/m/v1/projects/${p}/inbox`;

  it('a client user reads its own chats, a thread and the unread summary, and marks a chat read', async () => {
    const summary = await call('GET', `${inbox(project)}/summary`, { token: client });
    expect(summary.statusCode).toBe(200);
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: client });
    expect(list.statusCode).toBe(200);
    const chats = list.json().chats as { conversationId: string }[];
    expect(chats.length).toBeGreaterThan(0);
    const id = chats[0]?.conversationId as string;
    const thread = await call('GET', `${inbox(project)}/chats/${id}/messages?limit=20`, {
      token: client,
    });
    expect(thread.statusCode).toBe(200);
    expect(thread.json().messages.length).toBeGreaterThan(0);
    const read = await call('POST', `${inbox(project)}/chats/${id}/read`, {
      token: client,
      body: { readUpTo: new Date().toISOString() },
    });
    expect(read.statusCode).toBe(200);
  });

  it("a client user cannot read another client project's chats or thread (404)", async () => {
    const staffList = await call('GET', `${inbox(other)}/chats?limit=1`, { token: staff });
    const foreignChat = (staffList.json().chats as { conversationId: string }[])[0]
      ?.conversationId as string;
    const urls = [
      `${inbox(other)}/summary`,
      `${inbox(other)}/chats`,
      `${inbox(other)}/chats/${foreignChat}/messages`,
    ];
    for (const url of urls) {
      const res = await call('GET', url, { token: client });
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toEqual({ error: { code: 'NOT_FOUND' } });
    }
    const read = await call('POST', `${inbox(other)}/chats/${foreignChat}/read`, {
      token: client,
      body: { readUpTo: new Date().toISOString() },
    });
    expect(read.statusCode).toBe(404);
  });

  it('R9: a user stars a chat for themselves only, the Starred tab lists it, and an unstar removes it', async () => {
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: staff });
    const id = (list.json().chats as { conversationId: string }[])[0]?.conversationId as string;
    const star = (token: string, starred: boolean) =>
      call('POST', `${inbox(project)}/chats/${id}/star`, { token, body: { starred } });
    const starredIds = async (token: string) =>
      (
        (await call('GET', `${inbox(project)}/chats?tab=starred`, { token })).json().chats as {
          conversationId: string;
        }[]
      ).map((c) => c.conversationId);

    expect((await star(staff, true)).json()).toEqual({ starred: true });
    expect(await starredIds(staff)).toEqual([id]);
    // a star is private to the person who set it: the client user does not see it
    expect(await starredIds(client)).not.toContain(id);
    expect((await star(staff, true)).statusCode).toBe(200); // starring twice is not an error
    expect((await star(staff, false)).json()).toEqual({ starred: false });
    expect(await starredIds(staff)).toEqual([]);
  });

  it('a client user stars a chat of its own project (the tab lists it)', async () => {
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: client });
    const id = (list.json().chats as { conversationId: string }[])[0]?.conversationId as string;
    const res = await call('POST', `${inbox(project)}/chats/${id}/star`, {
      token: client,
      body: { starred: true },
    });
    expect(res.statusCode).toBe(200);
    const starred = await call('GET', `${inbox(project)}/chats?tab=starred`, { token: client });
    expect(
      (starred.json().chats as { conversationId: string }[]).map((c) => c.conversationId),
    ).toEqual([id]);
    // The delete policy of every tenant table is staff-only, so the service removes a client's own star as the system.
    const off = await call('POST', `${inbox(project)}/chats/${id}/star`, {
      token: client,
      body: { starred: false },
    });
    expect(off.json()).toEqual({ starred: false });
    const after = await call('GET', `${inbox(project)}/chats?tab=starred`, { token: client });
    expect(after.json().chats).toEqual([]);
  });

  it("a client user cannot star another client project's chat, or open its files (404)", async () => {
    const staffList = await call('GET', `${inbox(other)}/chats?limit=1`, { token: staff });
    const foreignChat = (staffList.json().chats as { conversationId: string }[])[0]
      ?.conversationId as string;
    const star = await call('POST', `${inbox(other)}/chats/${foreignChat}/star`, {
      token: client,
      body: { starred: true },
    });
    expect(star.statusCode).toBe(404);
    const media = await call(
      'GET',
      `/m/v1/projects/${other}/whatsapp/messages/${crypto.randomUUID()}/media`,
      { token: client },
    );
    expect(media.statusCode).toBe(404);
    // a message that does not exist or has no stored file is a 404 too, never a 500
    const none = await call(
      'GET',
      `/m/v1/projects/${project}/whatsapp/messages/${crypto.randomUUID()}/media`,
      { token: client },
    );
    expect(none.statusCode).toBe(404);
  });

  it('R8: a client user replies on its own chat, and the thread shows it as sent from the CRM', async () => {
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: client });
    const id = (list.json().chats as { conversationId: string }[])[0]?.conversationId as string;
    // an open window and a connected number, whatever the seed left
    await withSystem(project, async (tx) => {
      await tx.execute(
        sql`update wa_conversations set last_inbound_at = now() where id = ${id}::uuid`,
      );
      await tx.execute(
        sql`update wa_numbers set health = 'connected', health_reason = null where project_id = ${project}::uuid`,
      );
    });
    const url = `/m/v1/projects/${project}/whatsapp/conversations/${id}/messages`;
    const body = { text: 'On my way', clientRequestId: crypto.randomUUID() };
    const first = await call('POST', url, { token: client, body });
    expect(first.statusCode).toBe(200);
    expect(first.json().duplicate).toBe(false);
    // a repeated request id is one message: covered on the service (the route's test-mode audit assertion counts a repeat as zero)
    const thread = await call('GET', `${inbox(project)}/chats/${id}/messages?limit=5`, {
      token: client,
    });
    const sent = (thread.json().messages as { id: string; origin: string; text: string }[]).find(
      (m) => m.id === first.json().messageId,
    );
    expect(sent).toMatchObject({ origin: 'crm', text: 'On my way' });
  });

  it('M5 7c: a client user sends one photo as raw bytes; the type comes from the bytes, a bad file or a closed window is refused', async () => {
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: client });
    const id = (list.json().chats as { conversationId: string }[])[0]?.conversationId as string;
    await withSystem(project, async (tx) => {
      await tx.execute(
        sql`update wa_conversations set last_inbound_at = now() where id = ${id}::uuid`,
      );
      await tx.execute(
        sql`update wa_numbers set health = 'connected', health_reason = null where project_id = ${project}::uuid`,
      );
    });
    const base = `/m/v1/projects/${project}/whatsapp/conversations/${id}/media`;
    const q = (name: string) =>
      `?clientRequestId=${crypto.randomUUID()}&fileName=${encodeURIComponent(name)}&caption=Hello`;
    const octet = { 'content-type': 'application/octet-stream' };
    // a png named .pdf is still a photo
    const ok = await call('POST', `${base}${q('brochure.pdf')}`, {
      token: client,
      body: files.PNG,
      headers: octet,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().duplicate).toBe(false);
    const thread = await call('GET', `${inbox(project)}/chats/${id}/messages?limit=5`, {
      token: client,
    });
    const sent = (thread.json().messages as { id: string; type: string }[]).find(
      (m) => m.id === ok.json().messageId,
    );
    expect(sent?.type).toBe('image');
    // bytes that are no allowed type are refused
    const bad = await call('POST', `${base}${q('x.png')}`, {
      token: client,
      body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      headers: octet,
    });
    expect(bad.statusCode).toBe(422);
    // no token: no way in
    const anon = await call('POST', `${base}${q('x.png')}`, { body: files.PNG, headers: octet });
    expect(anon.statusCode).toBe(401);
    // another client's chat is a 404
    const staffList = await call('GET', `${inbox(other)}/chats?limit=1`, { token: staff });
    const foreign = (staffList.json().chats as { conversationId: string }[])[0]
      ?.conversationId as string;
    const res = await call(
      'POST',
      `/m/v1/projects/${other}/whatsapp/conversations/${foreign}/media${q('x.png')}`,
      { token: client, body: files.PNG, headers: octet },
    );
    expect(res.statusCode).toBe(404);
  });

  it('R8: a reply is refused with a reason when the window is closed, and a blank or foreign one is refused', async () => {
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: client });
    const id = (list.json().chats as { conversationId: string }[])[0]?.conversationId as string;
    await withSystem(project, async (tx) => {
      await tx.execute(
        sql`update wa_conversations set last_inbound_at = now() - interval '25 hours' where id = ${id}::uuid`,
      );
      await tx.execute(
        sql`update wa_numbers set health = 'connected', health_reason = null where project_id = ${project}::uuid`,
      );
    });
    const url = `/m/v1/projects/${project}/whatsapp/conversations/${id}/messages`;
    const closed = await call('POST', url, {
      token: client,
      body: { text: 'Hello', clientRequestId: crypto.randomUUID() },
    });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error.details).toEqual({ reason: 'window_closed' });
    const blank = await call('POST', url, {
      token: client,
      body: { text: '   ', clientRequestId: crypto.randomUUID() },
    });
    expect(blank.statusCode).toBe(422);

    const staffList = await call('GET', `${inbox(other)}/chats?limit=1`, { token: staff });
    const foreign = (staffList.json().chats as { conversationId: string }[])[0]
      ?.conversationId as string;
    const res = await call(
      'POST',
      `/m/v1/projects/${other}/whatsapp/conversations/${foreign}/messages`,
      { token: client, body: { text: 'Hi', clientRequestId: crypto.randomUUID() } },
    );
    expect(res.statusCode).toBe(404);
    const retry = await call(
      'POST',
      `/m/v1/projects/${other}/whatsapp/messages/${crypto.randomUUID()}/retry`,
      { token: client },
    );
    expect(retry.statusCode).toBe(404);
  });

  it("M11 S1: a client user raises and reads a ticket on the phone, staff mark it, nobody reads another client's", async () => {
    const made = await call('POST', '/m/v1/tickets', {
      token: client,
      body: {
        projectId: project,
        clientRequestId: crypto.randomUUID(),
        subject: 'Phone ticket',
        message: 'Raised from the app.',
      },
    });
    expect(made.statusCode, made.body).toBe(200);
    const id = made.json().ticket.id as string;
    expect(made.json().view).toBe('client');

    // The wrong role: only a client user raises a ticket, staff are refused and nothing is written.
    const asStaff = await call('POST', '/m/v1/tickets', {
      token: staff,
      body: {
        projectId: project,
        clientRequestId: crypto.randomUUID(),
        subject: 'Raised by staff',
        message: 'Not allowed.',
      },
    });
    expect(asStaff.statusCode, asStaff.body).toBe(403);
    const written = await db.query<{ n: number }>(
      "select count(*)::int as n from support_tickets where subject = 'Raised by staff'",
    );
    expect(written.rows[0]?.n).toBe(0);

    const listed = await call('GET', '/m/v1/tickets', { token: staff }); // staff: every project, no projectId
    expect(listed.statusCode).toBe(200);
    expect(listed.json().rows.map((r: { id: string }) => r.id)).toContain(id);
    expect((await call('GET', '/m/v1/tickets', { token: client })).statusCode).toBe(403); // a client names a project

    const mineOnly = await call('GET', `/m/v1/tickets?projectId=${project}`, { token: client });
    expect(mineOnly.statusCode).toBe(200);

    expect(
      (
        await call('POST', `/m/v1/tickets/${id}/status`, {
          token: client,
          body: { projectId: project, status: 'resolved' },
        })
      ).statusCode,
    ).toBe(403);
    const marked = await call('POST', `/m/v1/tickets/${id}/status`, {
      token: staff,
      body: { projectId: project, status: 'resolved' },
    });
    expect(marked.statusCode, marked.body).toBe(200);
    expect(marked.json().view).toBe('staff');

    const seen = await call('GET', `/m/v1/tickets/${id}?projectId=${project}`, { token: client });
    expect(seen.json().ticket.status).toBe('resolved');
    expect(seen.json()).not.toHaveProperty('statusChangedByName');

    // The emails this made go to every manager of the shared test database: take them off the queue again so they do
    // not crowd out the queue tests.
    await db.query(
      "delete from pgboss.job where name = 'email.send' and data->'data'->>'link' like $1",
      [`%${id}%`],
    );

    // A ticket of another client: 404 whichever project the client names.
    const foreign = (
      await db.query<{ id: string }>(
        "insert into support_tickets (project_id, client_request_id, subject, message) values ($1, $2, 'x', 'y') returning id",
        [other, crypto.randomUUID()],
      )
    ).rows[0]?.id as string;
    for (const p of [project, other]) {
      const res = await call('GET', `/m/v1/tickets/${foreign}?projectId=${p}`, { token: client });
      expect(res.statusCode, p).toBe(404);
    }
  });

  // M24 S8 widened the phone's PATCH to the web's body: it was the name alone (an empty one 422, any other field 422).
  it('M10 S9: staff rename a lead (audited), a client user is refused (403), a foreign lead is 404', async () => {
    const url = (id: string) => `/m/v1/leads/${id}`;
    const ok = await call('PATCH', url(leadId), {
      token: staff,
      body: { projectId: project, name: 'Layla Renamed' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().lead.name).toBe('Layla Renamed');
    expect(ok.json().changed).toBe(true);
    const nothing = await call('PATCH', url(leadId), {
      token: staff,
      body: { projectId: project },
    });
    expect(nothing.statusCode).toBe(422); // at least one field, as on the web
    const asClient = await call('PATCH', url(leadId), {
      token: client,
      body: { projectId: project, name: 'Hacked' },
    });
    expect(asClient.statusCode).toBe(403);
    const foreign = await call('PATCH', url(otherLeadId), {
      token: staff,
      body: { projectId: project, name: 'Nope' },
    });
    expect(foreign.statusCode).toBe(404);
  });

  // M24 S8: the behaviour is tested in lead-edit-routes.test.ts; here the delete route is refused once.
  it('M24 S8: a client user cannot delete a lead (403), a foreign lead is 404', async () => {
    const url = (id: string) => `/m/v1/leads/${id}?projectId=${project}`;
    expect((await call('DELETE', url(leadId), { token: client })).statusCode).toBe(403);
    expect((await call('DELETE', url(otherLeadId), { token: staff })).statusCode).toBe(404);
  });

  it('M10 S1: marking a chat as a lead works for staff and a client user, twice gives the same lead, a foreign chat is 404', async () => {
    const list = await call('GET', `${inbox(project)}/chats?limit=5`, { token: client });
    const id = (list.json().chats as { conversationId: string }[])[0]?.conversationId as string;
    const url = (p: string, c: string) => `/m/v1/projects/${p}/whatsapp/conversations/${c}/lead`;
    const first = await call('POST', url(project, id), { token: client });
    expect(first.statusCode).toBe(200);
    const leadOf = first.json() as { leadId: string; created: boolean };
    expect(leadOf.leadId).toMatch(/^[0-9a-f-]{36}$/);
    const again = await call('POST', url(project, id), { token: staff });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ leadId: leadOf.leadId, created: false });
    const staffList = await call('GET', `${inbox(other)}/chats?limit=1`, { token: staff });
    const foreign = (staffList.json().chats as { conversationId: string }[])[0]
      ?.conversationId as string;
    const res = await call('POST', url(other, foreign), { token: client });
    expect(res.statusCode).toBe(404);
  });

  it('R16: a client user lists the tasks of its own project (200), gets 404 on another, and finds no task at an unknown id', async () => {
    const own = await call('GET', `/m/v1/projects/${project}/tasks`, { token: client });
    expect(own.statusCode).toBe(200);
    expect(own.json().timezone).toContain('/');
    const foreign = await call('GET', `/m/v1/projects/${other}/tasks`, { token: client });
    expect(foreign.statusCode).toBe(404);
    const done = await call('POST', `/m/v1/projects/${project}/tasks/${leadId}/done`, {
      token: client,
      body: { projectId: project },
    });
    expect(done.statusCode).toBe(404);
  });

  it('staff list the tasks of a client project and finish one (audited once, done stays done)', async () => {
    const list = await call('GET', `/m/v1/projects/${project}/tasks?status=open`, { token: staff });
    expect(list.statusCode).toBe(200);
    expect(list.json().timezone).toContain('/'); // an IANA zone such as Asia/Dubai
    const open = (list.json().tasks as { id: string; doneAt: string | null }[]).find(
      (t) => !t.doneAt,
    );
    expect(open, 'the seed has an open task for this client project').toBeDefined();
    const done = await call('POST', `/m/v1/projects/${project}/tasks/${open?.id}/done`, {
      token: staff,
      body: { projectId: project },
    });
    expect(done.statusCode).toBe(200);
    expect(done.json().doneAt).not.toBeNull();
    // the body's project must be the path's
    const mismatch = await call('POST', `/m/v1/projects/${project}/tasks/${open?.id}/done`, {
      token: staff,
      body: { projectId: other },
    });
    expect(mismatch.statusCode).toBe(422);
  });

  it('a task is created by staff and by a client user on its own project, for a lead too', async () => {
    for (const token of [staff, client]) {
      const made = await call('POST', `/m/v1/projects/${project}/tasks`, {
        token,
        body: { projectId: project, leadId, title: 'Call back', due: '2027-01-01T09:00' },
      });
      expect(made.statusCode).toBe(200);
      expect(made.json()).toMatchObject({ leadId, title: 'Call back', due: '2027-01-01T09:00' });
    }
    // the body's project must be the path's
    const mismatch = await call('POST', `/m/v1/projects/${project}/tasks`, {
      token: staff,
      body: { projectId: other, title: 'x', due: '2027-01-01T09:00' },
    });
    expect(mismatch.statusCode).toBe(422);
  });

  it('the overview is the client shape for a client user, the staff shape for staff, and 404 for a foreign project', async () => {
    const mine = await call('GET', `/m/v1/reports/overview?projectId=${project}`, {
      token: client,
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().view).toBe('client');
    expect(mine.json().kpis.waiting).toBeDefined();
    expect(mine.json().perDay).toHaveLength(30);
    const staffView = await call('GET', `/m/v1/reports/overview?projectId=${project}`, {
      token: staff,
    });
    expect(staffView.json().view).toBe('staff');
    const foreign = await call('GET', `/m/v1/reports/overview?projectId=${other}`, {
      token: client,
    });
    expect(foreign.statusCode).toBe(404);
  });

  // M18 S1: the full role matrix and the numbers are in reports-routes.test.ts; this case is the coverage touch.
  it('the report breakdown answers a client user for its own project, and 404s a foreign one', async () => {
    const mine = await call('GET', `/m/v1/reports/breakdown?projectId=${project}`, {
      token: client,
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().byOwner).toBeUndefined();
    const foreign = await call('GET', `/m/v1/reports/breakdown?projectId=${other}`, {
      token: client,
    });
    expect(foreign.statusCode).toBe(404);
  });
});

// M16 S1: the role matrix and the web parity of the integration routes are in integrations-routes.test.ts; these cases are
// the coverage touch, and check that a client user is kept out of the staff-only ones.
describe('M16 S1: integrations through the phone', () => {
  const numberId = '00000000-0000-4000-8000-0000000000aa';
  it('lists the cards for a client user and the numbers, and keeps the agency list for staff', async () => {
    expect(
      (await call('GET', `/m/v1/projects/${project}/integrations`, { token: client })).statusCode,
    ).toBe(200);
    expect(
      (await call('GET', `/m/v1/projects/${project}/whatsapp/numbers`, { token: client }))
        .statusCode,
    ).toBe(200);
    expect((await call('GET', '/m/v1/connections', { token: client })).statusCode).toBe(403);
    expect((await call('GET', '/m/v1/connections', { token: staff })).statusCode).toBe(200);
  });

  it('answers 404 for a number that is not there, and 403 to a client user for the staff-only ones', async () => {
    const base = `/m/v1/projects/${project}/whatsapp/numbers/${numberId}`;
    expect((await call('GET', `${base}/delete-counts`, { token: client })).statusCode).toBe(403);
    expect((await call('DELETE', base, { token: client })).statusCode).toBe(403);
    expect((await call('GET', `${base}/delete-counts`, { token: staff })).statusCode).toBe(404);
    expect((await call('DELETE', base, { token: staff })).statusCode).toBe(404);
    expect(
      (
        await call('POST', `/m/v1/projects/${project}/integrations/whatsapp/disconnect`, {
          token: client,
          body: { projectId: project, numberId },
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('M16 S4: the website form through the phone', () => {
  it('starts the form, saves addresses, makes a new key, and refuses a sign-in connector', async () => {
    const connect = await call('POST', `/m/v1/projects/${project}/integrations/website/connect`, {
      token: client,
      body: { projectId: project },
    });
    expect(connect.statusCode).toBe(200);
    expect(
      (
        await call('PUT', `/m/v1/projects/${project}/forms/origins`, {
          token: client,
          body: { projectId: project, origins: ['https://one.example'] },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call('POST', `/m/v1/projects/${project}/forms/rotate`, {
          token: client,
          body: { projectId: project },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call('POST', `/m/v1/projects/${project}/integrations/meta/connect`, {
          token: client,
          body: { projectId: project },
        })
      ).statusCode,
    ).toBe(422);
  });
});

describe('M18 S2: the lead export through the phone', () => {
  it('gives rows to staff and to a client user of the project, and 401 with no session', async () => {
    const body = { projectId: project, limit: 2000 };
    expect((await call('POST', '/m/v1/leads/export', { token: client, body })).statusCode).toBe(
      200,
    );
    expect((await call('POST', '/m/v1/leads/export', { token: staff, body })).statusCode).toBe(200);
    expect((await call('POST', '/m/v1/leads/export', { body })).statusCode).toBe(401);
  });
});

describe('M18 S3: the CSV import through the phone', () => {
  it('stages a file for a client user of the project and reads it back; refuses a stranger and no session', async () => {
    const raw = { 'content-type': 'application/octet-stream' };
    const file = Buffer.from('name,phone\nAda,+971501110077\n');
    const url = `/m/v1/projects/${project}/csv-imports`;
    const staged = await call('POST', url, { token: client, body: file, headers: raw });
    expect(staged.statusCode, staged.body).toBe(200);
    const { uploadId } = staged.json();
    expect((await call('GET', `${url}/${uploadId}`, { token: client })).statusCode).toBe(200);
    // A start for another project than the path is refused before anything runs.
    const mismatch = await call('POST', `${url}/${uploadId}/start`, {
      token: client,
      body: { projectId: other, mapping: { name: 'name', phone: 'phone' } },
    });
    expect(mismatch.statusCode).toBe(422);
    expect((await call('POST', url, { token: staff, body: file, headers: raw })).statusCode).toBe(
      200,
    );
    expect(
      (
        await call('POST', `/m/v1/projects/${other}/csv-imports`, {
          token: client,
          body: file,
          headers: raw,
        })
      ).statusCode,
    ).toBe(404);
    expect((await call('POST', url, { body: file, headers: raw })).statusCode).toBe(401);
  });
});

describe('M4: push registration through the phone', () => {
  const token = () => `ExponentPushToken[${Math.random().toString(36).slice(2).padEnd(16, 'x')}]`;

  it('registers a phone for the signed-in person, and removes it', async () => {
    const t = token();
    const reg = await call('POST', '/m/v1/devices', {
      token: client,
      body: { token: t, platform: 'android' },
    });
    expect(reg.statusCode).toBe(200);
    const { rows } = await db.query('select user_id from device_tokens where token = $1', [t]);
    expect(rows).toHaveLength(1);
    const del = await call('POST', '/m/v1/devices/remove', { token: client, body: { token: t } });
    expect(del.statusCode).toBe(200);
    expect((await db.query('select 1 from device_tokens where token = $1', [t])).rowCount).toBe(0);
  });

  it('the phone belongs to the session it was registered with: signing out removes it (M22-08)', async () => {
    const u = await seedUser();
    const mine = (await mobileSignIn(u.email)).active.sessionToken;
    const t = token();
    const reg = await call('POST', '/m/v1/devices', {
      token: mine,
      body: { token: t, platform: 'ios' },
    });
    expect(reg.statusCode).toBe(200);
    const { rows } = await db.query(
      `select s.token_hash = encode(sha256($2::bytea), 'hex') as own from device_tokens d
       join sessions s on s.id = d.session_id where d.token = $1`,
      [t, mine],
    );
    expect(rows).toEqual([{ own: true }]);
    const out = await call('POST', '/m/v1/auth/logout', { token: mine, body: {} });
    expect(out.statusCode).toBe(200);
    expect((await db.query('select 1 from device_tokens where token = $1', [t])).rowCount).toBe(0);
  });

  it("one person cannot remove another person's phone", async () => {
    const t = token();
    await call('POST', '/m/v1/devices', { token: client, body: { token: t, platform: 'ios' } });
    await call('POST', '/m/v1/devices/remove', { token: staff, body: { token: t } });
    expect((await db.query('select 1 from device_tokens where token = $1', [t])).rowCount).toBe(1);
    await call('POST', '/m/v1/devices/remove', { token: client, body: { token: t } });
  });

  it('refuses a token that is not an Expo push token, a bad platform, and an anonymous caller', async () => {
    for (const body of [
      { token: 'not-a-token', platform: 'ios' },
      { token: token(), platform: 'windows' },
      {},
    ]) {
      expect((await call('POST', '/m/v1/devices', { token: client, body })).statusCode).toBe(422);
    }
    expect(
      (await call('POST', '/m/v1/devices', { body: { token: token(), platform: 'ios' } }))
        .statusCode,
    ).toBe(401);
  });

  it('reads and saves the notification preferences; quiet hours need both ends', async () => {
    const first = await call('GET', '/m/v1/notification-prefs', { token: client });
    expect(first.json()).toMatchObject({ muted: false, quietStart: null, quietEnd: null });
    const body = { muted: true, quietStart: '22:00', quietEnd: '07:00', timezone: 'Asia/Dubai' };
    expect((await call('PUT', '/m/v1/notification-prefs', { token: client, body })).json()).toEqual(
      body,
    );
    expect((await call('GET', '/m/v1/notification-prefs', { token: client })).json()).toEqual(body);
    // staff keep their own
    expect((await call('GET', '/m/v1/notification-prefs', { token: staff })).json().muted).toBe(
      false,
    );
    const half = await call('PUT', '/m/v1/notification-prefs', {
      token: client,
      body: { ...body, quietEnd: null },
    });
    expect(half.statusCode).toBe(422);
    const badTime = await call('PUT', '/m/v1/notification-prefs', {
      token: client,
      body: { ...body, quietStart: '25:00' },
    });
    expect(badTime.statusCode).toBe(422);
    await call('PUT', '/m/v1/notification-prefs', {
      token: client,
      body: { muted: false, quietStart: null, quietEnd: null, timezone: 'UTC' },
    });
  });
});

// M15: the behaviour is tested in contacts-routes.test.ts; here each route is reached once for the coverage check below.
describe('M15: contacts through the phone', () => {
  it('a client user is refused on every contact route of its own client project', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    for (const [method, path] of [
      ['GET', '/contacts'],
      ['GET', `/contacts/${id}`],
      ['DELETE', `/contacts/${id}`],
    ] as const) {
      const res = await call(method, `/m/v1${path}?projectId=${project}`, { token: client });
      expect(res.statusCode, `${method} ${path}`).toBe(403);
    }
  });
});

// M14: the behaviour is tested in pipeline-routes.test.ts; here each route is reached once for the coverage check below.
describe('M14: the pipeline through the phone', () => {
  it('a client user is refused on both routes of its own client project', async () => {
    const at = `/m/v1/projects/${project}`;
    const body = { projectId: project, stageId: '00000000-0000-4000-8000-000000000001' };
    const board = await call('GET', `${at}/pipeline`, { token: client });
    const move = await call('POST', `${at}/leads/${leadId}/stage`, { token: client, body });
    expect([board.statusCode, move.statusCode]).toEqual([403, 403]);
  });
});

// M19 S1: the behaviour is tested in admin-routes.test.ts; here each route is reached once for the coverage check below.
describe('M19: client projects through the phone', () => {
  it('a client user reads its own client project and nothing of the agency', async () => {
    const at = `/m/v1/projects/${project}`;
    const details = { name: 'New name', city: 'Dubai', industry: 'Fitness' };
    const codes = [
      await call('GET', '/m/v1/projects', { token: client }),
      await call('POST', '/m/v1/projects', { token: client, body: details }),
      await call('PATCH', `${at}/details`, {
        token: client,
        body: { projectId: project, ...details },
      }),
      await call('GET', at, { token: client }),
      await call('GET', `/m/v1/projects/${other}/favicon`, { token: client }),
    ].map((res) => res.statusCode);
    expect(codes).toEqual([403, 403, 403, 200, 404]);
  });
});

// M22-05: a client user of `project` asks every route that names a client project for `other`: never data, always the
// route guard's 404. One table, and the coverage check below it fails for a project route that is neither here nor listed
// as not about a client project, so a new route cannot slip in with a single case of its own.
const NO_PROJECT_ROUTES = new Set([
  'POST /m/v1/auth/login',
  'POST /m/v1/auth/code/verify',
  'POST /m/v1/auth/code/send',
  'POST /m/v1/auth/logout',
  'GET /m/v1/me',
  'GET /m/v1/projects',
  'POST /m/v1/projects', // creates a client project (staff only)
  'GET /m/v1/projects/options',
  'GET /m/v1/connections', // staff, across every client project
  'POST /m/v1/devices',
  'POST /m/v1/devices/remove',
  'GET /m/v1/notification-prefs',
  'PUT /m/v1/notification-prefs',
  ...CASES.flatMap((c) => c.noProject),
]);
describe('M22-05: a client user of another client project is never given anything', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  type Row = [method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown];
  const table = (): Row[] => {
    const at = `/m/v1/projects/${other}`;
    const q = `?projectId=${other}`;
    return [
      ['GET', `${at}`],
      ['GET', `${at}/favicon`],
      [
        'PATCH',
        `${at}/details`,
        { projectId: other, name: 'x', city: 'Dubai', industry: 'Fitness' },
      ],
      ['GET', `/m/v1/contacts${q}`],
      ['GET', `/m/v1/contacts/${id}${q}`],
      ['DELETE', `/m/v1/contacts/${id}${q}`],
      ['GET', `${at}/pipeline`],
      ['POST', `${at}/leads/${otherLeadId}/stage`, { projectId: other, stageId: id }],
      ['GET', `/m/v1/leads${q}`],
      ['GET', `/m/v1/leads/${otherLeadId}${q}`],
      ['POST', `/m/v1/leads/${otherLeadId}/status`, { projectId: other, to: 'mql' }],
      ['POST', `/m/v1/leads/${otherLeadId}/assign`, { projectId: other, ownerId: null }],
      ['PATCH', `/m/v1/leads/${otherLeadId}`, { projectId: other, name: 'Someone' }],
      ['DELETE', `/m/v1/leads/${otherLeadId}${q}`],
      ['GET', `/m/v1/leads/${otherLeadId}/notes${q}`],
      ['POST', `/m/v1/leads/${otherLeadId}/notes`, { projectId: other, text: 'x' }],
      ['POST', '/m/v1/leads/export', { projectId: other }],
      ['GET', `/m/v1/reports/overview${q}`],
      ['GET', `/m/v1/reports/breakdown${q}&dimension=source`],
      ['GET', `${at}/integrations`],
      ['POST', `${at}/integrations/meta/disconnect`, { projectId: other }],
      ['POST', `${at}/integrations/meta/connect`, { projectId: other }],
      ['PUT', `${at}/forms/origins`, { projectId: other, origins: ['https://example.com'] }],
      ['POST', `${at}/forms/rotate`, { projectId: other }],
      ['GET', `${at}/whatsapp/numbers`],
      ['GET', `${at}/whatsapp/numbers/${id}/delete-counts`],
      ['DELETE', `${at}/whatsapp/numbers/${id}`, { projectId: other, name: 'x' }],
      ['POST', `${at}/csv-imports`, Buffer.from('name,phone\nA,+971500000000\n')],
      ['POST', `${at}/csv-imports/${id}/start`, { projectId: other, mapping: { name: 'name' } }],
      ['GET', `${at}/csv-imports/${id}`],
      ['GET', `${at}/inbox/summary`],
      ['GET', `${at}/inbox/chats`],
      ['GET', `${at}/inbox/chats/${id}/messages`],
      ['POST', `${at}/inbox/chats/${id}/read`, { readUpTo: '2026-01-01T00:00:00.000Z' }],
      ['POST', `${at}/inbox/chats/${id}/star`, { projectId: other, starred: true }],
      ['GET', `${at}/whatsapp/messages/${id}/media`],
      ['POST', `${at}/whatsapp/conversations/${id}/messages`, { text: 'x', clientRequestId: id }],
      [
        'POST',
        `${at}/whatsapp/conversations/${id}/media?clientRequestId=${id}&fileName=a.png`,
        Buffer.from('x'),
      ],
      ['POST', `${at}/whatsapp/conversations/${id}/lead`, { projectId: other }],
      ['POST', `${at}/whatsapp/messages/${id}/retry`, { projectId: other }],
      ['GET', `${at}/tasks`],
      ['POST', `${at}/tasks`, { projectId: other, title: 'x', due: '2027-01-01T09:00' }],
      ['POST', `${at}/tasks/${id}/done`, { projectId: other }],
      ['GET', `/m/v1/tickets${q}`],
      ['GET', `/m/v1/tickets/${id}${q}`],
      [
        'POST',
        '/m/v1/tickets',
        {
          projectId: other,
          clientRequestId: id,
          subject: 'A question for support',
          message: 'Hello',
        },
      ],
      ['POST', `/m/v1/tickets/${id}/status`, { projectId: other, status: 'resolved' }],
      ...CASES.flatMap((c) => c.foreign(other)),
    ];
  };
  const asked = new Set<string>();

  it('answers 404 on every route, and never 200', async () => {
    const wrong: string[] = [];
    for (const [method, url, body] of table()) {
      const path = url.split('?')[0] ?? '';
      for (const key of routeSpecs.keys()) {
        const [m, pattern] = key.split(' ') as [string, string];
        if (m === method && new RegExp(`^${pattern.replace(/:[A-Za-z]+/g, '[^/]+')}$`).test(path))
          asked.add(key);
      }
      const res = await app.inject({
        method,
        url,
        payload: body as object | Buffer | undefined,
        headers: {
          ...bearer(client),
          ...(Buffer.isBuffer(body) ? { 'content-type': 'application/octet-stream' } : {}),
        },
        remoteAddress: freshIp(),
      });
      if (res.statusCode !== 404)
        wrong.push(`${method} ${url.replace(other, 'OTHER')} -> ${res.statusCode}`);
    }
    expect(wrong).toEqual([]);
  });

  it('has a case for every route that names a client project, so a new route cannot be missed', () => {
    const missing = [...routeSpecs.keys()].filter((key) => {
      const spec = routeSpecs.get(key);
      return spec?.channel === 'mobile' && !asked.has(key) && !NO_PROJECT_ROUTES.has(key);
    });
    expect(
      missing,
      'add it to the table, or to NO_PROJECT_ROUTES if it names no client project',
    ).toEqual([]);
  });
});

// Every route a phone can reach has been requested above: a new /m/v1 route without a case here fails this.
describe('coverage of the mobile routes', () => {
  it('every registered mobile route was requested', () => {
    const missing = [...routeSpecs.entries()]
      .filter(([key, spec]) => spec.channel === 'mobile' && !touched.has(key))
      .map(([key]) => key)
      // Asked as all four people in the test beside their own file (its cases file lists them).
      .filter((key) => !CASES.some((c) => c.routes.includes(key)));
    expect(missing, 'add a case for each new mobile route').toEqual([]);
  });
});
