import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectClientSafe } from '../../../tests/helpers/client-safe.ts';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { allPages } from '../../../tests/helpers/paging.ts';
import { clientLeadRow, type LeadsPage, leadsPage } from '../../contracts/leads.ts';
import { getPool } from '../../db/index.ts';
import { buildSeed, type SeedLead } from '../../db/seed/build.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { likePattern, phoneDigits } from './filters.ts';

// GET /leads on the seed (F4b S1, S2, S7). The expected rows come from buildSeed, not from the query under test.

const expected = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
  clients: Record<string, { byStatus: Record<'new' | 'mql' | 'sql' | 'not_qualified', number> }>;
};
const NOW = new Date(expected.now);
const plan = buildSeed(NOW);
const realOf = (key: string): SeedLead[] =>
  plan.clients.find((c) => c.client.key === key)?.leads.filter((l) => !l.isTest) ?? [];

let app: FastifyInstance;
let managerToken: string;
let clientToken: string;
const project: Record<string, string> = {};
const manager: Record<string, string> = {};
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: NOW });
  const built = await buildTestApp();
  app = built.app;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  for (const c of CLIENTS) project[c.key] = rows.find((r) => r.name === c.name)?.id as string;
  const managers = await db.query<{ id: string; email: string }>(
    "select id, email from users where role = 'manager' and email like '%@sharkx.ae'",
  );
  for (const m of managers.rows) manager[m.email.split('.')[0] as string] = m.id;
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

const get = (params: Record<string, string>, token = managerToken) =>
  app.inject({
    method: 'GET',
    url: `/leads?${new URLSearchParams(params)}`,
    headers: asSession(token),
  });

async function page(params: Record<string, string>, token = managerToken): Promise<LeadsPage> {
  const res = await get(params, token);
  expect(res.statusCode, res.body).toBe(200);
  return leadsPage.parse(res.json());
}

/** Every row of the filtered list, read page by page. */
const everyLead = (params: Record<string, string>, token = managerToken) =>
  allPages((n) => page({ ...params, limit: '100', page: String(n) }, token));

const phones = (p: LeadsPage) => p.rows.map((r) => r.phone).sort();
const phonesOf = (ls: SeedLead[]) => ls.map((l) => l.phoneE164).sort();
const matching = (key: string, q: string) =>
  realOf(key).filter((l) =>
    [l.name, l.campaign].some((v) => v.toLowerCase().includes(q.toLowerCase())),
  );

describe('tab counts', () => {
  it('equal the hand-checked seed numbers for every client, and add up', async () => {
    for (const c of CLIENTS) {
      const by = expected.clients[c.key]?.byStatus;
      const p = await page({ projectId: project[c.key] as string });
      expect(p.counts, c.name).toEqual({
        all: realOf(c.key).length,
        unreviewed: by?.new,
        mql: by?.mql,
        sql: by?.sql,
        not_qualified: by?.not_qualified,
      });
      expect(p.counts.all).toBe(
        p.counts.unreviewed + p.counts.mql + p.counts.sql + p.counts.not_qualified,
      );
      expect(p.total).toBe(p.counts.all);
    }
  });

  it('do not change with the tab; total and rows follow the tab', async () => {
    const all = await page({ projectId: project.lum as string });
    for (const tab of ['unreviewed', 'mql', 'sql', 'not_qualified'] as const) {
      const p = await page({ projectId: project.lum as string, tab });
      const status = tab === 'unreviewed' ? 'new' : tab;
      expect(p.counts, tab).toEqual(all.counts);
      expect(p.total, tab).toBe(all.counts[tab]);
      expect(phones(p), tab).toEqual(phonesOf(realOf('lum').filter((l) => l.status === status)));
      expect(p.rows.every((r) => r.status === status)).toBe(true);
    }
  });

  it('follow the filters', async () => {
    const p = await page({ projectId: project.lum as string, q: 'botox', tab: 'mql' });
    const hits = matching('lum', 'botox');
    expect(p.counts.all).toBe(hits.length);
    expect(p.counts.mql).toBe(hits.filter((l) => l.status === 'mql').length);
    expect(p.total).toBe(p.counts.mql);
  });
});

describe('filters', () => {
  it('source', async () => {
    const source = realOf('lum')[0]?.source as string;
    const p = await page({ projectId: project.lum as string, source });
    expect(phones(p)).toEqual(phonesOf(realOf('lum').filter((l) => l.source === source)));
  });

  it('owner, and owner combined with source', async () => {
    const aisha = realOf('lum').filter((l) => l.ownerIndex === 0);
    const p = await page({ projectId: project.lum as string, owner: manager.aisha as string });
    expect(aisha.length).toBeGreaterThan(0);
    expect(phones(p)).toEqual(phonesOf(aisha));
    const source = aisha[0]?.source as string;
    const both = await page({
      projectId: project.lum as string,
      owner: manager.aisha as string,
      source,
    });
    expect(phones(both)).toEqual(phonesOf(aisha.filter((l) => l.source === source)));
  });

  it("owner 'unassigned'", async () => {
    const lead = realOf('lum')[2] as SeedLead;
    const where = 'where project_id = $1 and external_id = $2';
    const externalId = `seed-lum-${plan.clients[0]?.leads.indexOf(lead)}`;
    const before = await db.query(`select owner_id from leads ${where}`, [project.lum, externalId]);
    await db.query(`update leads set owner_id = null ${where}`, [project.lum, externalId]);
    const p = await page({ projectId: project.lum as string, owner: 'unassigned' });
    expect(phones(p)).toEqual([lead.phoneE164]);
    expect(p.counts.all).toBe(1);
    await db.query('update leads set owner_id = $3 where project_id = $1 and external_id = $2', [
      project.lum,
      externalId,
      before.rows[0].owner_id,
    ]);
  });

  it('search on name and campaign, any case', async () => {
    const name = realOf('lum')[0]?.name.slice(0, 5).toUpperCase() as string;
    expect(phones(await page({ projectId: project.lum as string, q: name }))).toEqual(
      phonesOf(matching('lum', name)),
    );
    const byCampaign = await page({ projectId: project.lum as string, q: 'lip filler' });
    expect(byCampaign.rows.length).toBeGreaterThan(0);
    expect(phones(byCampaign)).toEqual(phonesOf(matching('lum', 'lip filler')));
  });

  it('search on a phone, written the local way or with +971', async () => {
    const lead = realOf('lum')[0] as SeedLead;
    const rest = lead.phoneE164.slice(4); // after +971
    const local = `0${rest.slice(0, 2)} ${rest.slice(2, 5)} ${rest.slice(5)}`;
    for (const q of [local, `+971 ${rest}`, `00971${rest}`, lead.phoneE164]) {
      expect(phones(await page({ projectId: project.lum as string, q })), q).toEqual([
        lead.phoneE164,
      ]);
    }
    expect(phoneDigits('050 412')).toBe('50412');
    expect(phoneDigits('+971 50 412')).toBe('97150412');
    expect(phoneDigits('Botox 12')).toBeNull();
  });

  it('% and _ are literal', async () => {
    for (const q of ['%', '_', 'bot_x']) {
      expect((await page({ projectId: project.lum as string, q })).rows, q).toEqual([]);
    }
    const phone = realOf('lum')[1]?.phoneE164 as string;
    const rename = (campaign: string) =>
      db.query(
        `update leads set campaign = $3 from contacts c
         where c.id = leads.contact_id and leads.project_id = $1 and c.phone_e164 = $2`,
        [project.lum, phone, campaign],
      );
    await rename('50% off');
    const p = await page({ projectId: project.lum as string, q: '50%' });
    expect(phones(p)).toEqual([phone]);
    await rename(realOf('lum')[1]?.campaign as string);
    expect(likePattern('a\\b%c_')).toBe('%a\\\\b\\%c\\_%');
  });

  it('sources list what the client has, whatever is filtered', async () => {
    const want = [...new Set(realOf('lum').map((l) => l.source))].sort();
    const p = await page({
      projectId: project.lum as string,
      q: 'nothing matches this',
      tab: 'sql',
    });
    expect(p.rows).toEqual([]);
    expect([...p.sources].sort()).toEqual(want);
  });
});

describe('test leads', () => {
  it('are in no row, count or search, for staff and client', async () => {
    const { rows } = await db.query<{ id: string }>(
      'select id from leads where project_id = $1 and is_test',
      [project.lum],
    );
    expect(rows).toHaveLength(1);
    for (const token of [managerToken, clientToken]) {
      const all = await everyLead({ projectId: project.lum as string }, token);
      expect(all.rows.map((r) => r.id)).not.toContain(rows[0]?.id);
      expect(all.rows).toHaveLength(all.counts.all);
      const search = await page({ projectId: project.lum as string, q: 'Test lead' }, token);
      expect(search.rows).toEqual([]);
      expect(search.counts.all).toBe(0);
    }
  });
});

describe('order and paging', () => {
  const bulk = randomUUID();
  beforeAll(async () => {
    await db.query('insert into projects (id, name) values ($1, $2)', [bulk, `Paging ${bulk}`]);
    await db.query(
      `insert into contacts (project_id, name, phone_e164)
       select $1, 'Person ' || g, '+97150' || lpad(g::text, 7, '0') from generate_series(1, 230) g`,
      [bulk],
    );
    // Pairs share a timestamp, so the id has to settle the order.
    await db.query(
      `insert into leads (project_id, contact_id, source, created_at)
       select $1, id, 'website', timestamptz '2026-11-01' + (substr(phone_e164, 7)::int / 2) * interval '1 minute'
       from contacts where project_id = $1`,
      [bulk],
    );
  });

  const ids = async (params: Record<string, string>) =>
    (await page({ projectId: bulk, ...params })).rows.map((r) => r.id);
  const newest = async () =>
    (
      await db.query<{ id: string }>(
        'select id from leads where project_id = $1 order by created_at desc, id desc',
        [bulk],
      )
    ).rows.map((r) => r.id);

  it('newest first, ties by id', async () => {
    expect(await ids({ limit: '50' })).toEqual((await newest()).slice(0, 50));
  });

  it('20 by default; 10, 50 and 100 are the other sizes; counts and total stay the full numbers', async () => {
    for (const [limit, n] of [
      [undefined, 20],
      ['10', 10],
      ['20', 20],
      ['50', 50],
      ['100', 100],
    ] as const) {
      const p = await page({ projectId: bulk, ...(limit ? { limit } : {}) });
      expect(p.rows, String(limit)).toHaveLength(n);
      expect(p.total).toBe(230);
      expect(p.counts.all).toBe(230);
    }
  });

  it('page 1 and 2 meet at the boundary, with no row twice and none skipped', async () => {
    const want = await newest();
    expect(await ids({ limit: '20', page: '1' })).toEqual(want.slice(0, 20));
    expect(await ids({ limit: '20', page: '2' })).toEqual(want.slice(20, 40));
    expect(await ids({ limit: '50', page: '3' })).toEqual(want.slice(100, 150));
  });

  it('the last page is partial; a page past the end is empty with the true total', async () => {
    const want = await newest();
    const last = await page({ projectId: bulk, limit: '100', page: '3' });
    expect(last.rows.map((r) => r.id)).toEqual(want.slice(200));
    expect(last.rows).toHaveLength(30);
    expect(last.total).toBe(230);
    const past = await page({ projectId: bulk, limit: '100', page: '4' });
    expect(past.rows).toEqual([]);
    expect(past.total).toBe(230);
    expect(past.counts.all).toBe(230);
    const far = await page({ projectId: bulk, limit: '10', page: '9999' });
    expect(far.rows).toEqual([]);
    expect(far.total).toBe(230);
  });

  it('a filter and a page together page the filtered set; the counts ignore the page', async () => {
    // "Person 1" matches Person 1, 10 to 19 and 100 to 199: 111 of the 230.
    const filtered = await allPages((n) =>
      page({ projectId: bulk, q: 'Person 1', limit: '100', page: String(n) }),
    );
    expect(filtered.total).toBe(111);
    expect(filtered.rows).toHaveLength(111);
    const second = await page({ projectId: bulk, q: 'Person 1', limit: '10', page: '2' });
    expect(second.rows.map((r) => r.id)).toEqual(filtered.rows.slice(10, 20).map((r) => r.id));
    expect(second.total).toBe(111);
    expect(second.counts.all).toBe(111);
    const past = await page({ projectId: bulk, q: 'Person 1', limit: '100', page: '3' });
    expect(past.rows).toEqual([]);
    expect(past.total).toBe(111);
  });

  it('a page size outside 10, 20, 50, 100 and a page below 1 are refused', async () => {
    const bads: Record<string, string>[] = [
      { limit: '5' },
      { limit: '40' },
      { limit: '200' },
      { limit: '0' },
      { page: '0' },
      { page: '-1' },
      { page: 'x' },
    ];
    for (const bad of bads) {
      expect((await get({ projectId: bulk, ...bad })).statusCode, JSON.stringify(bad)).toBe(422);
    }
  });
});

describe('staff view', () => {
  it('rows carry the owner name; the filter choices are the active managers', async () => {
    const p = await page({ projectId: project.lum as string });
    if (p.view !== 'staff') throw new Error('expected the staff view');
    const names = ['Aisha Rahman', 'Rami Haddad', 'Sana Idrissi'];
    expect(p.rows.every((r) => names.includes(r.ownerName as string))).toBe(true);
    for (const name of names) {
      expect(p.owners.find((o) => o.name === name)).toMatchObject({ active: true });
    }
    // Invited and without a lead here: not a choice.
    expect(p.owners.map((o) => o.id)).not.toContain(manager.yara);
  });

  it('a disabled manager who still owns a lead stays a choice, marked inactive', async () => {
    await db.query("update users set status = 'disabled' where id = $1", [manager.sana]);
    const p = await page({ projectId: project.lum as string });
    await db.query("update users set status = 'active' where id = $1", [manager.sana]);
    if (p.view !== 'staff') throw new Error('expected the staff view');
    expect(p.owners.find((o) => o.id === manager.sana)).toMatchObject({ active: false });
  });
});

describe('client view', () => {
  it('only the strict client fields, with the owner and the owner choices (R16)', async () => {
    const res = await get({ projectId: project.lum as string, limit: '100' }, clientToken);
    expect(res.statusCode).toBe(200);
    expectClientSafe(res.body, { leadWork: true });
    const body = res.json();
    expect(body.view).toBe('client');
    expect(body.rows).toHaveLength(Math.min(100, realOf('lum').length));
    for (const row of body.rows) expect(clientLeadRow.safeParse(row).success).toBe(true);
    expect(body.owners.length).toBeGreaterThan(0);
  });

  it('filters by owner like staff', async () => {
    const owner = manager.aisha as string;
    const query = { projectId: project.lum as string, owner };
    const own = (await get(query, clientToken)).json();
    expect(own.total).toBe((await page(query)).total);
    expect(own.total).toBeGreaterThan(0);
    for (const row of own.rows) expect(row.ownerId).toBe(owner);
  });

  it('another client is not found', async () => {
    expect((await get({ projectId: project.prl as string }, clientToken)).statusCode).toBe(404);
  });

  it('needs a session and a client id', async () => {
    expect((await get({ projectId: project.lum as string }, 'nope')).statusCode).toBe(401);
    expect((await get({})).statusCode).toBe(422);
  });
});

describe('the day filter (from, to)', () => {
  // The client's own calendar day of every seeded lead, worked out here from buildSeed and not by the query under test.
  const lum = CLIENTS.find((c) => c.key === 'lum');
  const dayOf = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: lum?.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  const days = () => {
    const by = new Map<string, SeedLead[]>();
    for (const l of realOf('lum'))
      by.set(dayOf(l.createdAt), [...(by.get(dayOf(l.createdAt)) ?? []), l]);
    return by;
  };

  it('one day (from = to) lists exactly the leads created on that day, and the tab counts follow it', async () => {
    const by = days();
    const [day, ls] = [...by.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
    if (!day || !ls) throw new Error('the seed has no leads');
    const p = await page({ projectId: project.lum as string, from: day, to: day });
    expect(p.total).toBe(ls.length);
    expect(p.counts.all).toBe(ls.length);
    expect(
      phones(await everyLead({ projectId: project.lum as string, from: day, to: day })),
    ).toEqual(phonesOf(ls));
  });

  it('a range includes both ends, and a day with no leads is an empty list, not an error', async () => {
    const sorted = [...days().keys()].sort();
    const a = sorted[0] as string;
    const b = sorted[Math.min(2, sorted.length - 1)] as string;
    const inRange = realOf('lum').filter((l) => dayOf(l.createdAt) >= a && dayOf(l.createdAt) <= b);
    const p = await page({ projectId: project.lum as string, from: a, to: b });
    expect(p.total).toBe(inRange.length);
    const none = await page({
      projectId: project.lum as string,
      from: '2001-01-01',
      to: '2001-01-01',
    });
    expect(none.total).toBe(0);
    expect(none.rows).toEqual([]);
  });

  it('works with the other filters, and for the client user too', async () => {
    const [day] = [...days().keys()].sort();
    const ls = (days().get(day as string) ?? []).filter((l) => l.status === 'new');
    const withTab = await page({
      projectId: project.lum as string,
      from: day as string,
      to: day as string,
      tab: 'unreviewed',
    });
    expect(withTab.total).toBe(ls.length);
    const asClient = await page(
      { projectId: project.lum as string, from: day as string, to: day as string },
      clientToken,
    );
    expect(asClient.total).toBe((days().get(day as string) ?? []).length);
  });

  it('refuses half a range, a backwards range and a date that is not a day', async () => {
    const base: Record<string, string> = { projectId: project.lum as string };
    const bad: Record<string, string>[] = [
      { from: '2026-11-13' },
      { to: '2026-11-13' },
      { from: '2026-11-14', to: '2026-11-13' },
      { from: '2026-13-45', to: '2026-13-45' },
      { from: 'yesterday', to: 'today' },
    ];
    for (const q of bad) {
      expect((await get({ ...base, ...q })).statusCode, JSON.stringify(q)).toBe(422);
    }
  });
});
