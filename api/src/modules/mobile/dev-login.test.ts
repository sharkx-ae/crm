import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { testEnv } from '../../../tests/helpers/env.ts';
import { freshIp, seedUser } from '../../../tests/helpers/http.ts';
import { buildApp } from '../../app.ts';
import { getPool } from '../../db/index.ts';
import { seed } from '../../db/seed.ts';
import { routeSpecs } from '../../lib/http/route.ts';

// The development-only sign-in (MOBILE_DEV_LOGIN=true). A separate file because it builds an app WITH the flag, and
// the route registry is per process: the main mobile tests must keep proving the route is absent without it.
const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
const db = rawClient();

const call = (method: 'GET' | 'POST', url: string, o: { token?: string; body?: unknown } = {}) =>
  app.inject({
    method,
    url,
    payload: o.body as object | undefined,
    headers: o.token ? { authorization: `Bearer ${o.token}` } : {},
    remoteAddress: freshIp(),
  });

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  await seedUser({ role: 'manager' });
  app = await buildApp(testEnv({ MOBILE_DEV_LOGIN: 'true' }));
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await db.end();
  await getPool().end();
});

describe('POST /m/v1/auth/dev-login (flag on)', () => {
  it('is registered, as the one mobile route with no web twin', () => {
    expect(routeSpecs.has('POST /m/v1/auth/dev-login')).toBe(true);
    expect(routeSpecs.has('POST /auth/dev-login')).toBe(false);
  });

  it('signs in as a client user without a password, with a normal session', async () => {
    const res = await call('POST', '/m/v1/auth/dev-login', { body: { as: 'client' } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ stage: 'active', me: { role: 'client' } });
    expect(body.me.projectIds).toHaveLength(1);

    const token = body.sessionToken as string;
    const [project] = body.me.projectIds as string[];
    const leads = await call('GET', `/m/v1/leads?projectId=${project}`, { token });
    expect(leads.statusCode).toBe(200);
    expect(leads.json().view).toBe('client'); // the client allowlist, not a staff view

    // an ordinary client session: another client project is not reachable
    const other = (
      await db.query<{ id: string }>('select id from projects where id <> $1 limit 1', [project])
    ).rows[0]?.id;
    const foreign = await call('GET', `/m/v1/leads?projectId=${other}`, { token });
    expect(foreign.statusCode).toBe(404);

    // and it can be signed out like any other
    expect((await call('POST', '/m/v1/auth/logout', { token, body: {} })).statusCode).toBe(200);
    expect((await call('GET', '/m/v1/me', { token })).statusCode).toBe(401);
  });

  it('signs in as staff (a manager), never as the super admin', async () => {
    const res = await call('POST', '/m/v1/auth/dev-login', { body: { as: 'staff' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().me.role).toBe('manager');
    const options = await call('GET', '/m/v1/projects/options', { token: res.json().sessionToken });
    expect(options.json().options.length).toBeGreaterThan(1);
  });

  it('refuses anything but client or staff', async () => {
    for (const as of ['super_admin', 'admin', '', 1]) {
      const res = await call('POST', '/m/v1/auth/dev-login', { body: { as } });
      expect(res.statusCode, String(as)).toBe(422);
    }
    expect((await call('POST', '/m/v1/auth/dev-login', { body: {} })).statusCode).toBe(422);
  });

  it('writes the audit row, marked as a dev login', async () => {
    await call('POST', '/m/v1/auth/dev-login', { body: { as: 'staff' } });
    const { rows } = await db.query(
      "select 1 from audit_log where action = 'auth.login' and meta->>'via' = 'dev_login'",
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
