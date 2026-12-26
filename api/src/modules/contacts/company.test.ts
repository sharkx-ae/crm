import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, seedProject } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { contactProfile, contactsPage } from '../../contracts/contacts.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';

// R16: Contacts of a B2B client. People who share a company email domain are one row and one profile.

let app: FastifyInstance;
let managerToken: string;
let clientToken: string;
let P: string;
let other: string;
const db = rawClient();
const ids: Record<string, string> = {};

/** A person with `n` real leads; the later the `day`, the more recent. */
async function person(
  key: string,
  email: string | null,
  o: { day: number; n?: number; status?: string; test?: boolean; projectId?: string },
) {
  const projectId = o.projectId ?? P;
  const phone = `+97155${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
  const c = await db.query(
    'insert into contacts (project_id, name, email, phone_e164) values ($1, $2, $3, $4) returning id',
    [projectId, key, email, phone],
  );
  ids[key] = c.rows[0].id;
  for (let i = 0; i < (o.n ?? 1); i++) {
    await db.query(
      `insert into leads (project_id, contact_id, source, status, is_test, created_at)
       values ($1, $2, 'website', $3, $4, $5)`,
      [projectId, ids[key], o.status ?? 'new', o.test ?? false, `2026-11-${o.day}T10:0${i}:00Z`],
    );
  }
}

beforeAll(async () => {
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  const manager = await seedUser({ role: 'manager' });
  managerToken = (await signIn(app, built.mail, manager.email)).token;
  const client = await seedUser({ role: 'client' });
  clientToken = (await signIn(app, built.mail, client.email)).token;
  P = (await seedProject(client.id, manager.id)).projectId;
  other = (await seedProject((await seedUser({ role: 'client' })).id, manager.id)).projectId;
  await db.query('delete from leads where project_id = any($1)', [[P, other]]);

  await person('Sara', 'example1@abc.com', { day: 10, n: 2, status: 'sql' });
  await person('Omar', 'Example2@ABC.com', { day: 20, status: 'mql' });
  await person('Hidden', 'test@abc.com', { day: 25, test: true });
  await person('Sales', 'x@sales.abc.com', { day: 11 });
  await person('Gmail A', 'a@gmail.com', { day: 12 });
  await person('Gmail B', 'b@gmail.com', { day: 13 });
  await person('Yahoo A', 'a@yahoo.fr', { day: 14 });
  await person('Yahoo B', 'b@yahoo.fr', { day: 15 });
  await person('Outlook A', 'a@outlook.com', { day: 16 });
  await person('Outlook B', 'b@outlook.com', { day: 17 });
  await person('Phone A', null, { day: 18 });
  await person('Phone B', null, { day: 19 });
  await person('Foreign', 'someone@abc.com', { day: 21, projectId: other });
  await db.query("update projects set business_type = 'b2b' where id = $1", [other]);
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const setType = (businessType: string, token = managerToken, id = P) =>
  app.inject({
    method: 'PATCH',
    url: `/projects/${id}/business-type`,
    headers: asSession(token),
    payload: { projectId: id, businessType },
  });
async function list(params: Record<string, string> = {}, projectId = P) {
  const res = await app.inject({
    method: 'GET',
    url: `/contacts?${new URLSearchParams({ projectId, limit: '100', ...params })}`,
    headers: asSession(managerToken),
  });
  expect(res.statusCode, res.body).toBe(200);
  return contactsPage.parse(res.json());
}
async function profile(key: string) {
  const res = await app.inject({
    method: 'GET',
    url: `/contacts/${ids[key]}?projectId=${P}`,
    headers: asSession(managerToken),
  });
  expect(res.statusCode, res.body).toBe(200);
  return contactProfile.parse(res.json());
}

describe('the client type', () => {
  it('starts as B2C; staff change it, one audit row; a client user and an unknown value cannot', async () => {
    const detail = await app.inject({
      method: 'GET',
      url: `/projects/${P}`,
      headers: asSession(managerToken),
    });
    expect(detail.json().businessType).toBe('b2c');
    expect((await setType('b2b', clientToken)).statusCode).toBe(403);
    expect((await setType('b2x')).statusCode).toBe(422);
    const res = await setType('b2b');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().businessType).toBe('b2b');
    const audit = await db.query(
      "select meta from audit_log where project_id = $1 and action = 'project.updated'",
      [P],
    );
    expect(audit.rows).toEqual([{ meta: { businessType: 'b2b' } }]);
    await setType('b2c');
  });
});

describe('B2C: everyone is their own contact', () => {
  it('the same company domain stays two rows and two profiles', async () => {
    const all = await list();
    expect(all.total).toBe(11);
    expect(all.rows.every((r) => r.company === null)).toBe(true);
    const sara = await profile('Sara');
    expect(sara.company).toBeNull();
    expect(sara.leads).toHaveLength(2);
  });
});

describe('B2B: one contact per company domain', () => {
  beforeAll(async () => {
    await setType('b2b');
  });

  it('one row for the company, whatever the letter case; mail providers and phones stay apart', async () => {
    const all = await list();
    expect(all.total).toBe(10);
    expect(all.rows).toHaveLength(10);
    const companies = all.rows.filter((r) => r.company);
    expect(companies).toHaveLength(1);
    // The newest person stands for the company; the test-only one is not counted.
    expect(companies[0]).toMatchObject({
      id: ids.Omar,
      company: { domain: 'abc.com', people: 2 },
      leadCount: 3,
      latestStatus: 'mql',
    });
    expect(all.rows[0]?.id).toBe(ids.Omar);
    for (const alone of ['Sales', 'Gmail A', 'Gmail B', 'Yahoo A', 'Yahoo B', 'Outlook A'])
      expect(all.rows.map((r) => r.id)).toContain(ids[alone]);
  });

  it('search finds the company by any of its people and still shows the whole company', async () => {
    for (const q of ['Sara', 'example1', '@abc.com']) {
      const found = await list({ q });
      const company = found.rows.find((r) => r.company);
      expect(company, q).toMatchObject({ company: { people: 2 }, leadCount: 3 });
    }
    expect((await list({ q: 'nobody-here' })).total).toBe(0);
  });

  it('the status filter reads the latest lead of the company', async () => {
    expect((await list({ status: 'mql' })).rows.map((r) => r.id)).toEqual([ids.Omar]);
    expect((await list({ status: 'sql' })).total).toBe(0);
  });

  it('pages and sorts by company, each row once; a page past the end keeps the total', async () => {
    const pages = [await list({ limit: '10' }), await list({ limit: '10', page: '2' })];
    expect(pages[0]?.rows).toHaveLength(10);
    expect(pages[1]).toEqual({ rows: [], total: 10 });
    const byLeads = await list({ sort: 'leads', dir: 'desc' });
    expect(byLeads.rows[0]?.company?.domain).toBe('abc.com');
    const byName = await list({ sort: 'contact', dir: 'asc' });
    expect(byName.rows[0]?.company?.domain).toBe('abc.com');
  });

  it('the profile is the same company from either person, with everyone and all the leads', async () => {
    for (const key of ['Sara', 'Omar']) {
      const p = await profile(key);
      expect(p.contact.id).toBe(ids[key]);
      expect(p.leads).toHaveLength(3);
      // Each lead says whose it is (R18).
      expect(p.leads.map((l) => l.contactId).sort()).toEqual([ids.Omar, ids.Sara, ids.Sara].sort());
      expect(p.company?.domain).toBe('abc.com');
      expect(p.company?.people.map((x) => [x.id, x.leadCount])).toEqual([
        [ids.Omar, 1],
        [ids.Sara, 2],
      ]);
    }
    expect((await profile('Gmail A')).company).toBeNull();
    expect((await profile('Phone A')).company).toBeNull();
  });

  it('never reaches another client with the same domain', async () => {
    const theirs = await list({}, other);
    expect(theirs.rows).toHaveLength(1);
    expect(theirs.rows[0]).toMatchObject({ id: ids.Foreign, company: null, leadCount: 1 });
  });

  it('back to B2C: everyone is separate again, nothing was merged', async () => {
    await setType('b2c');
    expect((await list()).total).toBe(11);
    expect((await profile('Omar')).leads).toHaveLength(1);
  });
});
