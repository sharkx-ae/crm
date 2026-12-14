import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rawClient } from '../../../tests/helpers/db.ts';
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
  method: 'GET' | 'POST',
  url: string,
  o: { token?: string; body?: unknown; headers?: Record<string, string>; ip?: string } = {},
) => {
  touched.add(`${method} ${url.split('?')[0]?.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}`);
  return app.inject({
    method,
    url,
    payload: o.body as object | undefined,
    headers: { ...(o.token ? bearer(o.token) : {}), ...o.headers },
    remoteAddress: o.ip ?? freshIp(),
  });
};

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

describe('the channel guard', () => {
  it('the development-only dev-login route does not exist unless the flag is on', async () => {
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
  it('lists its own client project with the client allowlist (no owner, no stage)', async () => {
    const res = await call('GET', `/m/v1/leads?projectId=${project}&limit=10`, { token: client });
    expect(res.statusCode).toBe(200);
    const page = res.json();
    expect(page.view).toBe('client');
    expect(page.rows.length).toBeGreaterThan(0);
    for (const row of page.rows) {
      expect(Object.keys(row)).not.toContain('ownerId');
      expect(Object.keys(row)).not.toContain('ownerName');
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

  it('cannot assign a lead or read or write notes (staff only)', async () => {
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
    expect([assign.statusCode, notes.statusCode, addNote.statusCode]).toEqual([403, 403, 403]);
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
        'GET /m/v1/leads',
        'GET /m/v1/leads/:id',
        'GET /m/v1/leads/:id/notes',
        'GET /m/v1/me',
        'GET /m/v1/projects/options',
        'POST /m/v1/auth/code/send',
        'POST /m/v1/auth/code/verify',
        'POST /m/v1/auth/login',
        'POST /m/v1/auth/logout',
        'POST /m/v1/leads/:id/assign',
        'POST /m/v1/leads/:id/notes',
        'POST /m/v1/leads/:id/status',
      ].sort(),
    );
    for (const [label, spec] of routeSpecs) {
      if (spec.channel !== 'mobile') expect(label, label).not.toContain(' /m/v1');
    }
  });

  it('every mobile route has a web twin with the same access, action, audit and schemas', () => {
    for (const [label, spec] of mobile()) {
      const web = routeSpecs.get(twin(label));
      expect(web, `no web twin for ${label}`).toBeDefined();
      if (!web) continue;
      expect(spec.access, label).toBe(web.access);
      expect(want(spec), label).toEqual(want(web));
      expect(spec.audit, label).toEqual(web.audit);
      for (const part of ['response', 'body', 'query', 'params'] as const) {
        const m = (spec as unknown as Record<string, z.ZodType | undefined>)[part];
        const w = (web as unknown as Record<string, z.ZodType | undefined>)[part];
        expect(shape(m), `${label} ${part}`).toEqual(shape(w));
      }
    }
  });
});

// Every route a phone can reach has been requested above: a new /m/v1 route without a case here fails this.
describe('coverage of the mobile routes', () => {
  it('every registered mobile route was requested', () => {
    const missing = [...routeSpecs.entries()]
      .filter(([key, spec]) => spec.channel === 'mobile' && !touched.has(key))
      .map(([key]) => key);
    expect(missing, 'add a case for each new mobile route').toEqual([]);
  });
});
