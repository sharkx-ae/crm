import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import * as s from '../../src/db/schema/index.ts';
import { seed } from '../../src/db/seed.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { withTenant } from '../../src/lib/tenant/index.ts';
import { rawClient } from '../helpers/db.ts';
import { asSession, buildTestApp, type Mail, seedUser, signIn } from '../helpers/http.ts';

// R2: every manager reaches every client. There is no per-manager client assignment and none is planned
// (docs/specs/CONTRACTS.md §1). This is a tripwire: it goes red the day someone makes `can()`, a service or an RLS
// policy project-aware for staff. The manager below has no relationship of any kind to either client.
const SEED_PASSWORD = 'Seed-password-2026';

let app: FastifyInstance;
let mail: Mail;
let manager: { id: string; token: string };
let lumiere: string;
let pearl: string;
let clients: string[];
const db = rawClient();

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
  app.inject({ method, url, headers: asSession(manager.token), payload });
const hours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  open: day <= 5,
  from: '09:00',
  to: '18:00',
}));
const one = async (sql: string, args: unknown[]) =>
  (await db.query<{ id: string }>(sql, args)).rows[0]?.id as string;

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: SEED_PASSWORD, reset: true });
  ({ app, mail } = await buildTestApp());
  const user = await seedUser({ role: 'manager' });
  manager = { id: user.id, token: (await signIn(app, mail, user.email)).token };
  const rows = await db.query<{ name: string; id: string }>('select name, id from projects');
  clients = rows.rows.map((r) => r.id);
  lumiere = rows.rows.find((r) => r.name === 'Lumière Aesthetics')?.id as string;
  pearl = rows.rows.find((r) => r.name === 'Pearl Derma Clinic')?.id as string;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('a manager with no tie to any client', () => {
  it('has no project ids and no project_members rows', async () => {
    expect((await call('GET', '/me')).json()).toMatchObject({ role: 'manager', projectIds: [] });
    const n = await db.query('select 1 from project_members where user_id = $1', [manager.id]);
    expect(n.rowCount).toBe(0);
  });

  it('the switcher lists every seeded client', async () => {
    const res = await call('GET', '/projects/options');
    expect(res.statusCode).toBe(200);
    const ids = res.json().options.map((o: { id: string }) => o.id);
    expect(clients).toHaveLength(5);
    expect(ids.sort()).toEqual([...clients].sort());
  });

  it('the Clients home has every client and totals equal to the sum of the rows', async () => {
    const res = await call('GET', '/projects');
    expect(res.statusCode).toBe(200);
    const { rows, totals } = res.json() as {
      rows: { id: string; newToday: number; unreplied: number; overdue: number }[];
      totals: { newToday: number; unreplied: number; overdue: number };
    };
    expect(rows.map((r) => r.id).sort()).toEqual([...clients].sort());
    const sum = (k: 'newToday' | 'unreplied' | 'overdue') => rows.reduce((a, r) => a + r[k], 0);
    expect(totals.newToday).toBe(sum('newToday'));
    expect(totals.unreplied).toBe(sum('unreplied'));
    expect(totals.overdue).toBe(sum('overdue'));
  });

  it.each(['lumiere', 'pearl'] as const)(
    'reads %s: detail, leads, contacts, overview',
    async (k) => {
      const projectId = k === 'lumiere' ? lumiere : pearl;
      const leadId = await one(
        'select id from leads where project_id = $1 and not is_test limit 1',
        [projectId],
      );
      const contactId = await one('select id from contacts where project_id = $1 limit 1', [
        projectId,
      ]);
      for (const url of [
        `/projects/${projectId}`,
        `/leads?projectId=${projectId}`,
        `/leads/${leadId}?projectId=${projectId}`,
        `/contacts?projectId=${projectId}`,
        `/contacts/${contactId}?projectId=${projectId}`,
        `/reports/overview?projectId=${projectId}`,
      ]) {
        const res = await call('GET', url);
        expect(res.statusCode, url).toBe(200);
        if (url.startsWith('/reports') || url.startsWith('/leads/')) {
          expect(res.json().view, url).toBe('staff');
        }
      }
    },
  );

  it('writes to a client it has nothing to do with, and each write is audited', async () => {
    const leadId = await one('select id from leads where project_id = $1 and not is_test limit 1', [
      pearl,
    ]);
    const owner = await seedUser({ role: 'client', projectId: pearl });
    const assigned = await call('POST', `/leads/${leadId}/assign`, {
      projectId: pearl,
      ownerId: owner.id,
    });
    expect(assigned.statusCode).toBe(200);
    const marked = await call('POST', `/leads/${leadId}/status`, { projectId: pearl, to: 'mql' });
    expect(marked.statusCode).toBe(200);
    const settings = await call('PATCH', `/projects/${pearl}/settings`, {
      projectId: pearl,
      timezone: 'Asia/Dubai',
      businessHours: hours,
    });
    expect(settings.statusCode).toBe(200);
    const invited = await call('POST', '/users/invite', {
      kind: 'client',
      name: 'R2 Front Desk',
      email: `r2-${Date.now()}@test.local`,
      projectId: pearl,
    });
    expect([200, 201]).toContain(invited.statusCode);

    const audit = await db.query<{ action: string }>(
      'select action from audit_log where actor_id = $1 and project_id = $2',
      [manager.id, pearl],
    );
    expect(audit.rowCount).toBeGreaterThanOrEqual(4);
  });

  it('the super-admin-only routes stay 403: create client, audit, invite a manager', async () => {
    const create = await call('POST', '/projects', {
      name: 'Nope Clinic',
      city: 'Dubai',
      industry: 'Dental',
      firstUser: { email: 'nope@test.local' },
    });
    expect(create.statusCode).toBe(403);
    expect((await call('GET', '/audit')).statusCode).toBe(403);
    const invite = await call('POST', '/users/invite', {
      kind: 'manager',
      name: 'Other Manager',
      email: 'other-manager@test.local',
    });
    expect(invite.statusCode).toBe(403);
  });

  it('withTenant({ role: manager }) reads leads, contacts and wa_messages of every project', async () => {
    for (const [name, table] of [
      ['leads', s.leads],
      ['contacts', s.contacts],
      ['wa_messages', s.waMessages],
    ] as const) {
      const have = await db.query<{ p: string }>(`select distinct project_id as p from ${name}`);
      const got = (
        await withTenant({ userId: manager.id, role: 'manager' }, (tx) =>
          tx.selectDistinct({ p: table.projectId }).from(table),
        )
      ).map((r) => r.p);
      expect(got.length, name).toBeGreaterThan(1);
      expect([...got].sort(), name).toEqual(have.rows.map((r) => r.p).sort());
    }
  });
});
