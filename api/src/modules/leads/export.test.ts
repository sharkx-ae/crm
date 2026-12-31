import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectClientSafe } from '../../../tests/helpers/client-safe.ts';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { allPages } from '../../../tests/helpers/paging.ts';
import { leadExportRows, leadsPage } from '../../contracts/leads.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';

// POST /leads/export (F4b S4): the export is the filtered list's rows, minus test leads, scoped by role.

const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let managerToken: string;
let clientToken: string;
let aisha: string;
const project: Record<string, string> = {};
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp();
  app = built.app;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  for (const c of CLIENTS) project[c.key] = rows.find((r) => r.name === c.name)?.id as string;
  aisha = (await db.query("select id from users where email = 'aisha.rahman@sharkx.ae'")).rows[0]
    .id;
  managerToken = (await signIn(app, built.mail, (await seedUser({ role: 'manager' })).email)).token;
  clientToken = (
    await signIn(
      app,
      built.mail,
      (
        await seedUser({ role: 'client', projectId: project.lum })
      ).email,
    )
  ).token;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

type Filter = Record<string, string>;
const exportOf = (filter: Filter, token = managerToken, projectId = project.lum) =>
  app.inject({
    method: 'POST',
    url: '/leads/export',
    headers: asSession(token),
    payload: { projectId, ...filter },
  });
const listOf = (filter: Filter, token = managerToken) =>
  allPages(async (page) => {
    const res = await app.inject({
      method: 'GET',
      url: `/leads?${new URLSearchParams({ projectId: project.lum as string, limit: '100', page: String(page), ...filter })}`,
      headers: asSession(token),
    });
    expect(res.statusCode, res.body).toBe(200);
    return leadsPage.parse(res.json());
  });

const COMBOS: [string, Filter][] = [
  ['everything', {}],
  ['a tab and a search', { tab: 'mql', q: 'botox' }],
  ['owner and source', { owner: 'AISHA', source: 'meta' }],
  ['unassigned, unreviewed', { owner: 'unassigned', tab: 'unreviewed' }],
];

describe('export equals the filtered list', () => {
  it.each(COMBOS)('%s: the same rows in the same order, no test leads', async (_name, raw) => {
    const filter = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, v === 'AISHA' ? aisha : v]),
    );
    const res = await exportOf(filter);
    expect(res.statusCode, res.body).toBe(200);
    const exported = leadExportRows.parse(res.json());
    const list = await listOf(filter);
    const key = (r: { phone: string | null; name: string | null }) => `${r.phone}|${r.name}`;
    expect(exported.rows.map(key)).toEqual(list.rows.map(key));
    expect(exported.rows.map((r) => r.receivedAt)).toEqual(list.rows.map((r) => r.createdAt));
    expect(exported.rows.map((r) => r.status)).toEqual(list.rows.map((r) => r.status));
    expect(exported.rows.some((r) => r.name === 'Test lead')).toBe(false);
  });

  it('is not paged: more rows than the list default of 20', async () => {
    const exported = leadExportRows.parse((await exportOf({})).json());
    const list = await listOf({});
    expect(exported.rows.length).toBe(list.counts.all);
    expect(exported.rows.length).toBeGreaterThan(14);
  });

  it('staff rows carry the owner name', async () => {
    const out = leadExportRows.parse((await exportOf({})).json());
    if (out.view !== 'staff') throw new Error('expected the staff view');
    expect(out.rows.every((r) => r.ownerName !== null)).toBe(true);
  });
});

describe('client export', () => {
  it('has the owner column, the strict client row, and only its own client', async () => {
    const res = await exportOf({}, clientToken);
    expect(res.statusCode, res.body).toBe(200);
    expectClientSafe(res.body, { leadWork: true });
    const out = leadExportRows.parse(res.json());
    expect(out.view).toBe('client');
    for (const row of out.rows) expect(Object.keys(row)).toContain('ownerName');
    const own = await listOf({}, clientToken);
    expect(out.rows).toHaveLength(own.counts.all);
  });

  it('cannot export another client; may filter by owner', async () => {
    expect((await exportOf({}, clientToken, project.prl)).statusCode).toBe(404);
    expect((await exportOf({ owner: 'unassigned' }, clientToken)).statusCode).toBe(200);
  });
});

describe('audit', () => {
  it('one lead.exported row with the row count and the filter shape, never a row or the search text', async () => {
    const search = 'lip filler';
    const before = await db.query(
      "select count(*) n from audit_log where action = 'lead.exported' and project_id = $1",
      [project.lum],
    );
    const res = await exportOf({ q: search, tab: 'sql' });
    const rows = leadExportRows.parse(res.json()).rows.length;
    const { rows: audit } = await db.query(
      "select actor_kind, meta from audit_log where action = 'lead.exported' and project_id = $1 order by at desc",
      [project.lum],
    );
    expect(audit.length).toBe(Number(before.rows[0].n) + 1);
    expect(audit[0].actor_kind).toBe('user');
    expect(audit[0].meta).toEqual({
      rows,
      tab: 'sql',
      source: null,
      owner: null,
      from: null,
      to: null,
      search: true,
    });
    expect(JSON.stringify(audit[0].meta)).not.toContain(search);
  });

  it('a client export is audited as the client', async () => {
    await exportOf({}, clientToken);
    const { rows } = await db.query(
      "select actor_kind from audit_log where action = 'lead.exported' order by at desc limit 1",
    );
    expect(rows[0].actor_kind).toBe('client');
  });
});

describe('too many rows', () => {
  const big = randomUUID();
  beforeAll(async () => {
    await db.query('insert into projects (id, name) values ($1, $2)', [big, `Big ${big}`]);
    await db.query(
      `insert into contacts (project_id, name, phone_e164)
       select $1, 'Person ' || g, '+9715' || lpad(g::text, 8, '0') from generate_series(1, 10001) g`,
      [big],
    );
    await db.query(
      "insert into leads (project_id, contact_id, source) select $1, id, 'website' from contacts where project_id = $1",
      [big],
    );
  });
  afterAll(async () => {
    await db.query('delete from projects where id = $1', [big]);
  });

  it('more than 10 000 is 422 with the reason, and writes no audit row', async () => {
    const res = await exportOf({}, managerToken, big);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details).toMatchObject({ reason: 'too_many' });
    const { rows } = await db.query(
      "select count(*) n from audit_log where action = 'lead.exported' and project_id = $1",
      [big],
    );
    expect(Number(rows[0].n)).toBe(0);
  });

  it('a made-up cursor does not get round the cap: the rows after it are counted too (M22-04)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/leads/export',
      headers: asSession(managerToken),
      payload: {
        projectId: big,
        limit: 2000,
        cursor: {
          createdAt: '2999-01-01T00:00:00.000000Z',
          id: '00000000-0000-4000-8000-000000000001',
        },
      },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details).toMatchObject({ reason: 'too_many' });
  });

  it("the web's first page of more than 10 000 is refused too, so no half file starts (R20 S1)", async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/leads/export',
      headers: asSession(managerToken),
      payload: { projectId: big, limit: 1_000 },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details).toMatchObject({ reason: 'too_many' });
  });

  it('narrowing the filter brings it back under the cap', async () => {
    const res = await exportOf({ q: 'Person 10001' }, managerToken, big);
    expect(res.statusCode, res.body).toBe(200);
    expect(leadExportRows.parse(res.json()).rows).toHaveLength(1);
  });
});

// The web asks for 1,000 rows at a time and sends each `nextCursor` back (web/src/app/api/export/[kind]/route.ts).
describe('an export in pages', () => {
  const paged = randomUUID();
  const TOTAL = 2_500;
  beforeAll(async () => {
    await db.query('insert into projects (id, name) values ($1, $2)', [paged, `Paged ${paged}`]);
    await db.query(
      `insert into contacts (project_id, name, phone_e164)
       select $1, 'Person ' || g, '+9715' || lpad(g::text, 8, '0') from generate_series(1, $2::int) g`,
      [paged, TOTAL],
    );
    // Seven leads share each instant and the instants are 1 microsecond apart: a cursor cut to milliseconds, or one that forgets
    // the id, would skip or repeat rows.
    await db.query(
      `insert into leads (project_id, contact_id, source, created_at)
       select $1, id, 'website',
              '2026-12-01T10:00:00Z'::timestamptz + (row_number() over (order by id) / 7) * interval '1 microsecond'
       from contacts where project_id = $1`,
      [paged],
    );
  });
  afterAll(async () => {
    await db.query('delete from projects where id = $1', [paged]);
  });

  const pageOf = (cursor?: unknown) =>
    app.inject({
      method: 'POST',
      url: '/leads/export',
      headers: asSession(managerToken),
      payload: { projectId: paged, limit: 1_000, ...(cursor ? { cursor } : {}) },
    });

  it('a limit below the number of leads gives a next page, and every lead comes exactly once', async () => {
    const sizes: number[] = [];
    const phones: (string | null)[] = [];
    let cursor: unknown;
    do {
      const res = await pageOf(cursor);
      expect(res.statusCode, `page ${sizes.length + 1}: ${res.body.slice(0, 300)}`).toBe(200);
      const page = leadExportRows.parse(res.json());
      sizes.push(page.rows.length);
      phones.push(...page.rows.map((r) => r.phone));
      cursor = page.nextCursor;
    } while (cursor && sizes.length < 10);
    expect(sizes).toEqual([1_000, 1_000, 500]);
    expect(new Set(phones).size).toBe(TOTAL);
    expect(phones).toHaveLength(TOTAL);
  });

  it('a limit equal to the number of rows has no next page', async () => {
    const narrowed = await app.inject({
      method: 'POST',
      url: '/leads/export',
      headers: asSession(managerToken),
      payload: { projectId: paged, limit: 1, q: 'Person 2500' },
    });
    expect(leadExportRows.parse(narrowed.json()).nextCursor ?? null).toBeNull();
  });

  // R20 S1: the rest of its "Done when" lines.
  const walk = async (projectId: string, token = managerToken, limit = 1_000) => {
    const rows: { phone: string | null }[] = [];
    const sizes: number[] = [];
    let cursor: unknown;
    do {
      const res = await app.inject({
        method: 'POST',
        url: '/leads/export',
        headers: asSession(token),
        payload: { projectId, limit, ...(cursor ? { cursor } : {}) },
      });
      expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
      const page = leadExportRows.parse(res.json());
      sizes.push(page.rows.length);
      rows.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor && sizes.length < 100);
    return { sizes, phones: rows.map((r) => r.phone) };
  };

  it('keeps newest first across the page breaks', async () => {
    const { rows } = await db.query<{ phone: string }>(
      `select c.phone_e164 phone from leads l join contacts c on c.id = l.contact_id
       where l.project_id = $1 order by l.created_at desc, l.id desc`,
      [paged],
    );
    expect((await walk(paged)).phones).toEqual(rows.map((r) => r.phone));
  });

  it.each([
    [1_000, [1_000]],
    [1_001, [1_000, 1]],
  ])('exactly %i leads all arrive', async (total, expected) => {
    const id = randomUUID();
    await db.query('insert into projects (id, name) values ($1, $2)', [id, `Edge ${id}`]);
    try {
      await db.query(
        `insert into contacts (project_id, name, phone_e164)
         select $1, 'Edge ' || g, '+9715' || lpad(g::text, 8, '0') from generate_series(1, $2::int) g`,
        [id, total],
      );
      await db.query(
        "insert into leads (project_id, contact_id, source) select $1, id, 'website' from contacts where project_id = $1",
        [id],
      );
      const { sizes, phones } = await walk(id);
      expect(sizes).toEqual(expected);
      expect(new Set(phones).size).toBe(total);
    } finally {
      await db.query('delete from projects where id = $1', [id]);
    }
  });

  it("a client user's pages hold only its own client project", async () => {
    const mine = await walk(project.lum as string, clientToken, 5);
    const { rows } = await db.query<{ phone: string | null }>(
      `select c.phone_e164 phone from leads l join contacts c on c.id = l.contact_id
       where l.project_id = $1 and not l.is_test order by l.created_at desc, l.id desc`,
      [project.lum],
    );
    expect(mine.sizes.length).toBeGreaterThan(1);
    expect(mine.phones).toEqual(rows.map((r) => r.phone));
  });
});

describe('request and route', () => {
  it('needs a session and a client id', async () => {
    expect((await exportOf({}, 'nope')).statusCode).toBe(401);
    const res = await app.inject({
      method: 'POST',
      url: '/leads/export',
      headers: asSession(managerToken),
      payload: {},
    });
    expect(res.statusCode).toBe(422);
  });

  it('asks can() for lead.export on the body client and declares one audit row', () => {
    const spec = routeSpecs.get('POST /leads/export');
    if (!spec) throw new Error('route not registered');
    const p = project.lum as string;
    expect((spec.action as (i: unknown) => unknown)({ body: { projectId: p } })).toEqual({
      action: 'lead.export',
      projectId: p,
    });
    expect(spec.audit).toBe('one');
  });
});
