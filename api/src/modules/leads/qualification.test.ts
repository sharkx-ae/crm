import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { DEFAULT_REASONS } from './qualification.ts';

// GET/PUT /projects/:projectId/qualification (F10b S3) and what a client sees after SHARKX saves.

const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let managerToken: string;
let clientToken: string;
const project: Record<string, string> = {};
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp();
  app = built.app;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  for (const c of CLIENTS) project[c.key] = rows.find((r) => r.name === c.name)?.id as string;
  const manager = await seedUser({ role: 'manager' });
  managerToken = (await signIn(app, built.mail, manager.email)).token;
  const client = await seedUser({ role: 'client', projectId: project.lum });
  clientToken = (await signIn(app, built.mail, client.email)).token;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const url = (id: string) => `/projects/${id}/qualification`;
const get = (id: string, token = managerToken) =>
  app.inject({ method: 'GET', url: url(id), headers: asSession(token) });
const put = (id: string, body: object, token = managerToken) =>
  app.inject({ method: 'PUT', url: url(id), headers: asSession(token), payload: body });
const valid = (id: string, over: object = {}) => ({
  projectId: id,
  mqlDefinition: 'Asked about price',
  sqlDefinition: 'Booked a visit',
  reasons: ['No budget', 'Too far'],
  ...over,
});
const savedRows = async (id: string) =>
  (
    await db.query(
      "select meta from audit_log where project_id = $1 and action = 'qualification.saved'",
      [id],
    )
  ).rows as { meta: Record<string, unknown> }[];
const newLead = async (projectId: string): Promise<string> => {
  const contact = await db.query<{ id: string }>(
    'insert into contacts (project_id, name, phone_e164) values ($1, $2, $3) returning id',
    [projectId, 'Q Test', `+9715${Math.floor(1e7 + Math.random() * 9e7)}`],
  );
  const lead = await db.query<{ id: string }>(
    "insert into leads (project_id, contact_id, source) values ($1, $2, 'website') returning id",
    [projectId, contact.rows[0]?.id],
  );
  return lead.rows[0]?.id as string;
};

describe('save', () => {
  it('a client with no row gets the defaults, then the first save inserts it', async () => {
    const p = project.prl as string;
    await db.query('delete from qualification_settings where project_id = $1', [p]);
    const before = await get(p);
    expect(before.json()).toEqual({
      mqlDefinition: '',
      sqlDefinition: '',
      reasons: DEFAULT_REASONS,
    });
    const res = await put(p, valid(p));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      mqlDefinition: 'Asked about price',
      sqlDefinition: 'Booked a visit',
      reasons: ['No budget', 'Too far'],
    });
    expect((await get(p)).json().reasons).toEqual(['No budget', 'Too far']);
  });

  it('a second save updates the same row (upsert), one row per project', async () => {
    const p = project.prl as string;
    await put(p, valid(p, { reasons: ['Other'] }));
    expect(
      (await db.query('select 1 from qualification_settings where project_id = $1', [p])).rowCount,
    ).toBe(1);
    expect((await get(p)).json().reasons).toEqual(['Other']);
  });

  it('trims text and keeps the order the staff gave', async () => {
    const p = project.prl as string;
    const res = await put(p, valid(p, { mqlDefinition: '  hi  ', reasons: [' Zeta ', 'Alpha'] }));
    expect(res.json()).toMatchObject({ mqlDefinition: 'hi', reasons: ['Zeta', 'Alpha'] });
  });

  it('writes exactly one audit row per save: counts and changed fields, never the text', async () => {
    const p = project.lum as string;
    const before = (await savedRows(p)).length;
    const res = await put(
      p,
      valid(p, { mqlDefinition: 'SECRET-MQL-TEXT', reasons: ['SECRET-REASON'] }),
    );
    expect(res.statusCode, res.body).toBe(200);
    const rows = await savedRows(p);
    expect(rows).toHaveLength(before + 1);
    const meta = rows.at(-1)?.meta;
    expect(meta).toMatchObject({ reasonCount: 1, changed: expect.arrayContaining(['reasons']) });
    expect(JSON.stringify(meta)).not.toContain('SECRET');
  });
});

describe('validation', () => {
  const p = () => project.lum as string;
  const bad = async (over: object) => {
    const before = (await savedRows(p())).length;
    const res = await put(p(), valid(p(), over));
    expect(res.statusCode, JSON.stringify(over).slice(0, 80)).toBe(422);
    expect((await savedRows(p())).length).toBe(before);
  };

  it('rejects an empty reasons list', () => bad({ reasons: [] }));
  it('rejects a blank reason', () => bad({ reasons: ['  '] }));
  it('rejects duplicate reasons, ignoring case and spaces', () =>
    bad({ reasons: ['No budget', ' no BUDGET '] }));
  it('rejects more than 20 reasons', () =>
    bad({ reasons: Array.from({ length: 21 }, (_, i) => `Reason ${i}`) }));
  it('accepts exactly 20 reasons, one of them 60 characters', async () => {
    const reasons = Array.from({ length: 19 }, (_, i) => `Reason ${i}`).concat('x'.repeat(60));
    expect((await put(p(), valid(p(), { reasons }))).statusCode).toBe(200);
  });
  it('rejects a reason of 61 characters', () => bad({ reasons: ['x'.repeat(61)] }));
  it('rejects a definition over 500 characters, accepts 500', async () => {
    await bad({ mqlDefinition: 'x'.repeat(501) });
    await bad({ sqlDefinition: 'x'.repeat(501) });
    const ok = await put(p(), valid(p(), { mqlDefinition: 'x'.repeat(500) }));
    expect(ok.statusCode).toBe(200);
  });
  it('rejects a body for another project than the path', async () => {
    const res = await put(p(), valid(project.prl as string));
    expect(res.statusCode).toBe(422);
  });
});

describe('who can use it', () => {
  it('a client user is refused on both routes and nothing is written', async () => {
    const p = project.lum as string;
    const before = (await savedRows(p)).length;
    expect((await get(p, clientToken)).statusCode).toBe(403);
    const res = await put(p, valid(p), clientToken);
    expect(res.statusCode).toBe(403);
    expect((await savedRows(p)).length).toBe(before);
  });
  it('a client user of another project cannot tell the project exists (404)', async () => {
    const p = project.prl as string;
    expect((await get(p, clientToken)).statusCode).toBe(404);
    expect((await put(p, valid(p), clientToken)).statusCode).toBe(404);
  });
  it('needs a session', async () => {
    const res = await get(project.lum as string, 'nope');
    expect(res.statusCode).toBe(401);
  });
  it('asks can() for qualification.manage on the path project; PUT declares one audit row', () => {
    const p = project.lum as string;
    for (const key of [
      'GET /projects/:projectId/qualification',
      'PUT /projects/:projectId/qualification',
    ]) {
      const spec = routeSpecs.get(key);
      if (!spec) throw new Error(`${key} not registered`);
      expect((spec.action as (i: unknown) => unknown)({ params: { projectId: p } })).toEqual({
        action: 'qualification.manage',
        projectId: p,
      });
    }
    expect(routeSpecs.get('PUT /projects/:projectId/qualification')?.audit).toBe('one');
  });
});

describe('what the client sees after a save', () => {
  it('a removed reason leaves the picker, and leads already marked with it keep the text', async () => {
    const p = project.lum as string;
    await put(p, valid(p, { reasons: ['Gone soon', 'Stays'] }));
    const id = await newLead(p);
    const marked = await app.inject({
      method: 'POST',
      url: `/leads/${id}/status`,
      headers: asSession(clientToken),
      payload: { projectId: p, to: 'not_qualified', reason: 'Gone soon' },
    });
    expect(marked.statusCode, marked.body).toBe(200);

    await put(p, valid(p, { mqlDefinition: 'New MQL words', reasons: ['Stays'] }));

    const detail = await app.inject({
      method: 'GET',
      url: `/leads/${id}?projectId=${p}`,
      headers: asSession(clientToken),
    });
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json()).toMatchObject({
      lead: { status: 'not_qualified', reason: 'Gone soon' },
      qualification: { mqlDefinition: 'New MQL words', reasons: ['Stays'] },
    });
    // The removed reason cannot be picked for a new mark.
    const other = await newLead(p);
    const again = await app.inject({
      method: 'POST',
      url: `/leads/${other}/status`,
      headers: asSession(clientToken),
      payload: { projectId: p, to: 'not_qualified', reason: 'Gone soon' },
    });
    expect(again.statusCode).toBe(422);
  });
});

describe('review edge cases', () => {
  it('a staff save for a project that does not exist is 404, not a 500', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await put(unknown, valid(unknown))).statusCode).toBe(404);
    expect((await get(unknown)).statusCode).toBe(404);
  });

  it('an XSS-looking reason and a formula-looking definition are stored as plain text', async () => {
    const p = project.prl as string;
    const xss = '<img src=x onerror=alert(1)>';
    const res = await put(
      p,
      valid(p, { mqlDefinition: '=HYPERLINK("x")', reasons: [xss, '=1+1'] }),
    );
    expect(res.statusCode, res.body).toBe(200);
    expect((await get(p)).json()).toMatchObject({
      mqlDefinition: '=HYPERLINK("x")',
      reasons: [xss, '=1+1'],
    });
  });

  it('two saves at once: both succeed, the stored list is one of them whole', async () => {
    const p = project.prl as string;
    const a = ['A1', 'A2', 'A3'];
    const b = ['B1', 'B2'];
    const [ra, rb] = await Promise.all([
      put(p, valid(p, { reasons: a })),
      put(p, valid(p, { reasons: b })),
    ]);
    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
    const stored = (await get(p)).json().reasons;
    expect([a, b]).toContainEqual(stored);
    expect(
      (await db.query('select 1 from qualification_settings where project_id = $1', [p])).rowCount,
    ).toBe(1);
  });

  it("a client user of A cannot export B's leads (404, nothing written)", async () => {
    const before = Number(
      (await db.query("select count(*) n from audit_log where action = 'lead.exported'")).rows[0].n,
    );
    const res = await app.inject({
      method: 'POST',
      url: '/leads/export',
      headers: asSession(clientToken),
      payload: { projectId: project.prl, tab: 'all' },
    });
    expect(res.statusCode).toBe(404);
    const after = Number(
      (await db.query("select count(*) n from audit_log where action = 'lead.exported'")).rows[0].n,
    );
    expect(after).toBe(before);
  });
});
