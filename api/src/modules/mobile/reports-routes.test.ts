import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  freshIp,
  type Mail,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { reportsBreakdown } from '../../contracts/reports.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';

// M18 S1: `GET /m/v1/reports/breakdown`, the phone twin of the web's `GET /reports/breakdown`. Real Postgres and the
// real service. The phone and the web must answer the same numbers for the same query, for every role.
const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let mail: Mail;
let project: string;
let other: string;
const db = rawClient();
const who: Record<'super' | 'manager' | 'client' | 'foreignClient', string> = {
  super: '',
  manager: '',
  client: '',
  foreignClient: '',
};
let managerId = '';
// The seed's own "now" is fixed, the route uses the real clock: a custom window around the seed's day always has leads.
const DAY = 864e5;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const WINDOW = `from=${day(Date.parse(now) - 60 * DAY)}&to=${day(Date.parse(now))}`;

const phone = (token: string | null, query: string) =>
  app.inject({
    method: 'GET',
    url: `/m/v1/reports/breakdown?${query}`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: freshIp(),
  });
const web = (token: string, query: string) =>
  app.inject({
    method: 'GET',
    url: `/reports/breakdown?${query}`,
    headers: asSession(token),
  });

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
  who.super = (await signInSuperAdmin(app, mail)).token;
  const manager = await seedUser({ role: 'manager' });
  managerId = manager.id;
  who.manager = (await signIn(app, mail, manager.email)).token;
  const client = await seedUser({ role: 'client', projectId: project });
  who.client = (await signIn(app, mail, client.email)).token;
  const foreign = await seedUser({ role: 'client', projectId: other });
  who.foreignClient = (await signIn(app, mail, foreign.email)).token;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('GET /m/v1/reports/breakdown', () => {
  it('is registered under /m/v1 as a mobile route with the web twin beside it', () => {
    expect(routeSpecs.get('GET /m/v1/reports/breakdown')?.channel).toBe('mobile');
    expect(routeSpecs.has('GET /reports/breakdown')).toBe(true);
  });

  it('answers staff with the owner table and the contract shape', async () => {
    for (const token of [who.super, who.manager]) {
      const res = await phone(token, `projectId=${project}&${WINDOW}`);
      expect(res.statusCode, res.body).toBe(200);
      const body = reportsBreakdown.parse(res.json());
      expect(body.byOwner).toBeDefined();
      expect(body.custom).toBe(true);
      expect(body.perDay).toHaveLength(61);
      expect(body.totals.leads).toBeGreaterThan(0);
    }
  });

  it('answers a client user of the project without any per-owner data', async () => {
    const res = await phone(who.client, `projectId=${project}&${WINDOW}`);
    expect(res.statusCode, res.body).toBe(200);
    const body = reportsBreakdown.parse(res.json());
    expect(body.totals.leads).toBeGreaterThan(0);
    expect(body.byOwner).toBeUndefined();
    expect(res.body).not.toContain('ownerName');
    expect(res.body).not.toContain('byOwner');
  });

  it('is 404 for a client user of another project, and 401 with no session', async () => {
    expect((await phone(who.foreignClient, `projectId=${project}`)).statusCode).toBe(404);
    expect((await phone(who.client, `projectId=${other}`)).statusCode).toBe(404);
    expect((await phone(null, `projectId=${project}`)).statusCode).toBe(401);
  });

  it('gives the very same numbers as the web for the same query, for every role', async () => {
    const queries = [
      `projectId=${project}`,
      `projectId=${project}&range=7`,
      `projectId=${project}&range=15`,
      `projectId=${project}&range=90`,
      `projectId=${project}&source=meta`,
      `projectId=${project}&status=mql`,
      `projectId=${project}&${WINDOW}`,
      `projectId=${project}&${WINDOW}&source=meta`,
      `projectId=${project}&${WINDOW}&status=sql`,
    ];
    for (const token of [who.super, who.manager, who.client]) {
      for (const query of queries) {
        const fromPhone = await phone(token, query);
        const fromWeb = await web(token, query);
        expect(fromPhone.statusCode, query).toBe(200);
        expect(fromPhone.json(), query).toEqual(fromWeb.json());
      }
    }
  });

  it('takes a custom range and the campaign filter, as the web does', async () => {
    const base = await phone(who.manager, `projectId=${project}&${WINDOW}`);
    const { from, to, campaigns } = base.json() as {
      from: string;
      to: string;
      campaigns: string[];
    };
    const queries = [
      `projectId=${project}&from=${from}&to=${to}`,
      ...(campaigns[0]
        ? [`projectId=${project}&campaign=${encodeURIComponent(campaigns[0])}`]
        : []),
      `projectId=${project}&campaign=__none__`,
    ];
    for (const query of queries) {
      const fromPhone = await phone(who.manager, query);
      expect(fromPhone.statusCode, query).toBe(200);
      expect(fromPhone.json(), query).toEqual((await web(who.manager, query)).json());
    }
    const custom = await phone(who.manager, `projectId=${project}&from=${from}&to=${to}`);
    expect(custom.json()).toMatchObject({ custom: true, from, to });
  });

  it('refuses a bad range with 422, as the web does', async () => {
    for (const query of [
      `projectId=${project}&range=8`,
      `projectId=${project}&from=2026-10-01`,
      `projectId=${project}&from=2026-12-01&to=2026-10-01`,
      `projectId=${project}&from=2025-01-01&to=2026-12-26`,
      `projectId=${project}&source=nope`,
      `projectId=${project}&status=nope`,
      'projectId=not-a-uuid',
    ]) {
      const res = await phone(who.manager, query);
      expect(res.statusCode, query).toBe(422);
      expect((await web(who.manager, query)).statusCode, query).toBe(422);
    }
  });

  it('counts towards the same 60 a minute as the Overview and the web (one bucket per person)', async () => {
    await withSystem(null, async (tx) => {
      for (let i = 0; i < rules.reports.limit; i++) {
        await hit(tx, rateKey('reports', managerId), rules.reports);
      }
    });
    const over = await phone(who.manager, `projectId=${project}`);
    expect(over.statusCode).toBe(429);
    // another person is not slowed down by it
    expect((await phone(who.super, `projectId=${project}`)).statusCode).toBe(200);
  });
});
