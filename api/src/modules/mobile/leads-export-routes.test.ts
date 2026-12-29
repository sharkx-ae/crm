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
import { leadExportRows } from '../../contracts/leads.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { exportPageRule } from './leads-export-routes.ts';

// M18 S2: `POST /m/v1/leads/export`, the phone twin of the web's `POST /leads/export`. Real Postgres and the real
// service. The same rows for the same filter, the same audit row, the same 20-in-15-minutes bucket.
const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let mail: Mail;
let project: string;
let other: string;
const db = rawClient();
const who = { super: '', manager: '', client: '', foreignClient: '' };
let clientId = '';

const phone = (token: string | null, body: unknown) =>
  app.inject({
    method: 'POST',
    url: '/m/v1/leads/export',
    payload: body as object,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: freshIp(),
  });
const web = (token: string, body: unknown) =>
  app.inject({
    method: 'POST',
    url: '/leads/export',
    payload: body as object,
    headers: asSession(token),
  });
const audits = async (projectId: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        "select count(*)::text as n from audit_log where project_id = $1 and action = 'lead.exported'",
        [projectId],
      )
    ).rows[0]?.n,
  );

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
  who.manager = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  const client = await seedUser({ role: 'client', projectId: project });
  clientId = client.id;
  who.client = (await signIn(app, mail, client.email)).token;
  who.foreignClient = (
    await signIn(app, mail, (await seedUser({ role: 'client', projectId: other })).email)
  ).token;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('POST /m/v1/leads/export', () => {
  it('is registered under /m/v1 as a mobile route with the web twin beside it', () => {
    const spec = routeSpecs.get('POST /m/v1/leads/export');
    expect(spec?.channel).toBe('mobile');
    expect(spec?.audit).toBe('one');
    expect(routeSpecs.has('POST /leads/export')).toBe(true);
  });

  it('gives every role the rows the web gives, the client user without the owner', async () => {
    for (const [name, token] of Object.entries(who).filter(([k]) => k !== 'foreignClient')) {
      const body = { projectId: project, tab: 'all', limit: 2000 };
      const res = await phone(token, body);
      expect(res.statusCode, `${name}: ${res.body}`).toBe(200);
      const parsed = leadExportRows.parse(res.json());
      expect(parsed.rows.length).toBeGreaterThan(0);
      expect(res.json()).toEqual((await web(token, body)).json());
      expect(parsed.view).toBe(name === 'client' ? 'client' : 'staff');
    }
  });

  it('follows the list filters, as the web does', async () => {
    const body = { projectId: project, source: 'meta', limit: 2000 };
    const res = await phone(who.manager, body);
    expect(res.statusCode, res.body).toBe(200);
    const rows = leadExportRows.parse(res.json()).rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.source === 'meta')).toBe(true);
    expect(res.json()).toEqual((await web(who.manager, body)).json());
  });

  it('continues with the cursor to the end of a list longer than one chunk, with no row twice', async () => {
    const seen: string[] = [];
    let cursor: unknown;
    for (let i = 0; i < 20; i++) {
      const res = await phone(who.manager, {
        projectId: project,
        limit: 4,
        ...(cursor ? { cursor } : {}),
      });
      expect(res.statusCode, res.body).toBe(200);
      const page = leadExportRows.parse(res.json());
      expect(page.rows.length).toBeLessThanOrEqual(4);
      seen.push(...page.rows.map((r) => `${r.receivedAt}|${r.phone}|${r.email}`));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(cursor).toBeFalsy();
    const all = leadExportRows
      .parse((await phone(who.manager, { projectId: project, limit: 2000 })).json())
      .rows.map((r) => `${r.receivedAt}|${r.phone}|${r.email}`);
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('writes one audit row for an export and the same on the web', async () => {
    const before = await audits(project);
    expect((await phone(who.client, { projectId: project, limit: 2000 })).statusCode).toBe(200);
    expect(await audits(project)).toBe(before + 1);
    expect((await web(who.client, { projectId: project, limit: 2000 })).statusCode).toBe(200);
    expect(await audits(project)).toBe(before + 2);
  });

  it('is 404 for a client user of another project, 401 with no session, 422 without a client project', async () => {
    expect((await phone(who.foreignClient, { projectId: project })).statusCode).toBe(404);
    expect((await phone(null, { projectId: project })).statusCode).toBe(401);
    expect((await phone(who.manager, {})).statusCode).toBe(422);
  });

  it('shares the 20 in 15 minutes bucket with the web, and a cursor chunk is not charged to it', async () => {
    await withSystem(null, async (tx) => {
      for (let i = 0; i < rules.leadsExport.limit; i++) {
        await hit(tx, rateKey('leads_export', clientId), rules.leadsExport);
      }
    });
    const res = await phone(who.client, { projectId: project, limit: 5 });
    expect(res.statusCode).toBe(429);
    expect((await web(who.client, { projectId: project, limit: 5 })).statusCode).toBe(429);
    const cursor = {
      createdAt: '2026-01-01T00:00:00.000000Z',
      id: '00000000-0000-4000-8000-000000000001',
    };
    expect((await phone(who.client, { projectId: project, limit: 5, cursor })).statusCode).toBe(
      200,
    );
  });

  it('counts the later pages too, in a bucket of their own, so a made-up cursor is not a way round the limit (M22-04)', async () => {
    const cursor = {
      createdAt: '2026-01-01T00:00:00.000000Z',
      id: '00000000-0000-4000-8000-000000000001',
    };
    const body = { projectId: project, limit: 5, cursor };
    const user = await seedUser({ role: 'manager' });
    const token = (await signIn(app, mail, user.email)).token;
    // A whole export (the 20 allowed, each of the most pages the app asks for) fits.
    expect(exportPageRule.limit).toBeGreaterThanOrEqual(20 * 4);
    await withSystem(null, async (tx) => {
      for (let i = 0; i < exportPageRule.limit; i++) {
        await hit(tx, rateKey('leads_export_page', user.id), exportPageRule);
      }
    });
    // This manager has used none of the first-page bucket, and still cannot page on.
    const refused = await phone(token, body);
    expect(refused.statusCode).toBe(429);
    expect(Number(refused.headers['retry-after'] ?? 1)).toBeGreaterThan(0);
    expect((await phone(token, { projectId: project, limit: 5 })).statusCode).toBe(200);
  });
});
