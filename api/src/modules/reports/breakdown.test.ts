import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectClientSafe } from '../../../tests/helpers/client-safe.ts';
import { ensureSuperAdmin, first, rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  type Mail,
  seedUser,
  signIn,
} from '../../../tests/helpers/http.ts';
import type { LeadStatus, Source } from '../../contracts/common.ts';
import { reportsBreakdown } from '../../contracts/reports.ts';
import { getPool } from '../../db/index.ts';
import * as s from '../../db/schema/index.ts';
import { buildSeed, type SeedLead } from '../../db/seed/build.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { getBreakdown } from './breakdown.ts';
import { getOverview } from './overview.ts';

// F13b step 2. Counts are worked out here from buildSeed, not from the SQL and not from expected.json.
// expected.json is only the Overview cross-check for the 30-day source totals and the two rates.

type Expected = {
  now: string;
  clients: Record<
    string,
    {
      overview: {
        mqlRate: number | null;
        sqlRate: number | null;
        bySource: Record<string, number>;
      };
    }
  >;
};
const expected = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as Expected;
const NOW = new Date(expected.now);
const DAY = 24 * 60 * 60 * 1000;

const localDay = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

type Bucket = { key: string | null; leads: number; mql: number; sql: number };

/** The tables a person would add up from the seed plan: local days, test leads dropped, names trimmed. */
function counted(leads: SeedLead[], timeZone: string, span: 7 | 30) {
  const today = localDay(NOW, timeZone);
  const start = addDays(today, -(span - 1));
  const inWindow = leads.filter((l) => {
    if (l.isTest) return false;
    const day = localDay(l.createdAt, timeZone);
    return day >= start && day <= today;
  });
  const group = (keyOf: (l: SeedLead) => string | null): Bucket[] => {
    const map = new Map<string, Bucket>();
    for (const l of inWindow) {
      const key = keyOf(l);
      const id = key ?? '\0';
      const cur = map.get(id) ?? { key, leads: 0, mql: 0, sql: 0 };
      cur.leads += 1;
      if (l.status === 'mql') cur.mql += 1;
      if (l.status === 'sql') cur.sql += 1;
      map.set(id, cur);
    }
    return [...map.values()].sort((a, b) => {
      if (a.leads !== b.leads) return b.leads - a.leads;
      // Postgres `text` order on this database: code points, uppercase before lowercase. Nulls last.
      const an = a.key ?? '\uffff';
      const bn = b.key ?? '\uffff';
      if (an < bn) return -1;
      if (an > bn) return 1;
      return 0;
    });
  };
  return {
    from: start,
    to: today,
    n: inWindow.length,
    bySource: group((l) => l.source),
    byCampaign: group((l) => {
      const trimmed = l.campaign.trim();
      return trimmed === '' ? null : trimmed;
    }),
  };
}

let app: FastifyInstance;
let mail: Mail;
let staff: ResolvedSession;
let clientLum: ResolvedSession;
let managerToken: string;
const project: Record<string, string> = {};
const db = rawClient();
const plan = buildSeed(NOW);

const session = (
  userId: string,
  role: ResolvedSession['role'],
  projectIds: string[] = [],
): ResolvedSession => ({
  userId,
  role,
  projectIds,
  locale: 'en',
  stage: 'active',
  sessionId: 'test',
  name: 'Test',
  email: 'test@test.local',
});

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: NOW });
  const built = await buildTestApp();
  app = built.app;
  mail = built.mail;
  staff = session(await ensureSuperAdmin(), 'super_admin');
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  for (const c of CLIENTS) project[c.key] = rows.find((r) => r.name === c.name)?.id as string;
  managerToken = (await signIn(app, built.mail, (await seedUser({ role: 'manager' })).email)).token;
  const lumUser = await seedUser({ role: 'client', projectId: project.lum });
  clientLum = session(lumUser.id, 'client', [project.lum as string]);
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

describe('reports by source and campaign, on the seed', () => {
  it('7 and 30 days match a count taken from the seed plan', async () => {
    for (const c of CLIENTS) {
      const built = plan.clients.find((row) => row.client.key === c.key);
      if (!built) throw new Error(c.key);
      for (const span of [7, 30] as const) {
        const want = counted(built.leads, c.timezone, span);
        const got = reportsBreakdown.parse(
          await getBreakdown(staff, project[c.key] as string, span, NOW),
        );
        expect(got.range, c.key).toBe(span);
        expect(got.from, `${c.key} ${span}`).toBe(want.from);
        expect(got.to, c.key).toBe(want.to);
        expect(
          got.bySource.reduce((n, row) => n + row.leads, 0),
          c.key,
        ).toBe(want.n);
        expect(
          got.byCampaign.reduce((n, row) => n + row.leads, 0),
          c.key,
        ).toBe(want.n);

        expect(
          got.bySource.map((row) => [row.source, row.leads, row.mql, row.sql, row.sqlRate]),
          `${c.key} sources ${span}`,
        ).toEqual(
          want.bySource.map((row) => [row.key, row.leads, row.mql, row.sql, row.sql / row.leads]),
        );
        expect(
          got.byCampaign.map((row) => [row.campaign, row.leads, row.mql, row.sql, row.sqlRate]),
          `${c.key} campaigns ${span}`,
        ).toEqual(
          want.byCampaign.map((row) => [row.key, row.leads, row.mql, row.sql, row.sql / row.leads]),
        );
      }
    }
  });

  it('30-day source totals and both rates match the Overview', async () => {
    for (const c of CLIENTS) {
      const e = expected.clients[c.key];
      if (!e) throw new Error(c.key);
      const got = await getBreakdown(staff, project[c.key] as string, 30, NOW);
      expect(Object.fromEntries(got.bySource.map((row) => [row.source, row.leads]))).toEqual(
        e.overview.bySource,
      );
      const leads = got.bySource.reduce((n, row) => n + row.leads, 0);
      const mql = got.bySource.reduce((n, row) => n + row.mql, 0);
      const sqlCount = got.bySource.reduce((n, row) => n + row.sql, 0);
      expect((mql + sqlCount) / leads, c.key).toBeCloseTo(e.overview.mqlRate as number, 4);
      expect(sqlCount / leads, c.key).toBeCloseTo(e.overview.sqlRate as number, 4);
    }
  });

  it('the client of a project sees the same tables as staff, and the test campaign is absent', async () => {
    const staffRows = await getBreakdown(staff, project.lum as string, 30, NOW);
    const clientRows = await getBreakdown(clientLum, project.lum as string, 30, NOW);
    expect(clientRows.bySource).toEqual(staffRows.bySource);
    expect(clientRows.byCampaign).toEqual(staffRows.byCampaign);
    const falcon = await getBreakdown(staff, project.fal as string, 30, NOW);
    expect(falcon.byCampaign.map((row) => row.campaign)).not.toContain('JVC 1BR Launch');
  });

  it('GET /reports/breakdown is wired for a manager', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/reports/breakdown?projectId=${project.lum}&range=7`,
      headers: asSession(managerToken),
    });
    expect(res.statusCode).toBe(200);
    const body = reportsBreakdown.parse(res.json());
    expect(body.range).toBe(7);
    expect(body.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

async function newClient(timezone: string) {
  const projectId = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx
      .insert(s.projects)
      .values({ id: projectId, name: `Reports ${projectId.slice(0, 6)}`, timezone });
  });
  return projectId;
}

async function addLead(
  projectId: string,
  o: { at: Date; status?: LeadStatus; source?: Source; campaign?: string | null; isTest?: boolean },
) {
  await withSystem(projectId, async (tx) => {
    const contact = first(
      await tx
        .insert(s.contacts)
        .values({ projectId, name: 'Hand-built' })
        .returning({ id: s.contacts.id }),
    );
    await tx.insert(s.leads).values({
      projectId,
      contactId: contact.id,
      source: o.source ?? 'meta',
      status: o.status ?? 'new',
      campaign: o.campaign,
      isTest: o.isTest ?? false,
      createdAt: o.at,
    });
  });
}

describe('reports breakdown edges', () => {
  it('cuts the 7-day window on the client zone, not UTC', async () => {
    const edge = new Date('2026-11-18T20:00:00.000Z'); // 19 Nov 00:00 Dubai, 18 Nov 21:00 Casablanca
    const dubai = await newClient('Asia/Dubai');
    const casa = await newClient('Africa/Casablanca');
    await addLead(dubai, { at: edge, status: 'sql', campaign: 'Edge' });
    await addLead(dubai, { at: new Date(edge.getTime() - 1000), status: 'sql', campaign: 'Out' });
    await addLead(casa, { at: edge, status: 'sql', campaign: 'Edge' });

    const inDubai = await getBreakdown(staff, dubai, 7, NOW);
    const inCasa = await getBreakdown(staff, casa, 7, NOW);
    expect(inDubai.from).toBe('2026-11-19');
    expect(inDubai.to).toBe('2026-11-25');
    expect(inDubai.byCampaign).toMatchObject([
      { campaign: 'Edge', leads: 1, mql: 0, sql: 1, sqlRate: 1 },
    ]);
    expect(inCasa.from).toBe('2026-11-19');
    expect(inCasa.bySource).toEqual([]);
    expect(inCasa.byCampaign).toEqual([]);
  });

  it('a lead inside 90 days and outside 30 changes only the 90-day table', async () => {
    const start = new Date('2026-08-27T20:00:00.000Z'); // 28 Aug 00:00 Dubai
    const id = await newClient('Asia/Dubai');
    await addLead(id, { at: start, status: 'mql', campaign: 'Old' });
    await addLead(id, { at: new Date(start.getTime() - 1000), status: 'sql', campaign: 'Older' });

    const wide = await getBreakdown(staff, id, 90, NOW);
    const narrow = await getBreakdown(staff, id, 30, NOW);
    expect(wide.from).toBe('2026-08-28');
    expect(wide.byCampaign).toMatchObject([
      { campaign: 'Old', leads: 1, mql: 1, sql: 0, sqlRate: 0 },
    ]);
    expect(narrow.from).toBe('2026-10-27');
    expect(narrow.bySource).toEqual([]);
    expect(narrow.byCampaign).toEqual([]);
  });

  it('buckets a Paris week that crosses the October clock change by local date', async () => {
    const parisNow = new Date('2026-10-27T12:00:00.000Z');
    const id = await newClient('Europe/Paris');
    await addLead(id, {
      at: new Date('2026-10-25T00:30:00.000Z'),
      status: 'sql',
      campaign: 'Before',
    });
    await addLead(id, {
      at: new Date('2026-10-25T01:30:00.000Z'),
      status: 'mql',
      campaign: 'After',
    });
    await addLead(id, {
      at: new Date('2026-10-20T22:00:00.000Z'),
      status: 'new',
      campaign: 'Start',
    });
    await addLead(id, { at: new Date('2026-10-20T21:59:59.000Z'), status: 'sql', campaign: 'Out' });

    const got = await getBreakdown(staff, id, 7, parisNow);
    expect(got.from).toBe('2026-10-21');
    expect(got.to).toBe('2026-10-27');
    expect(got.bySource).toMatchObject([
      { source: 'meta', leads: 3, mql: 1, sql: 1, sqlRate: 1 / 3 },
    ]);
    expect(got.byCampaign.map((row) => row.campaign)).toEqual(['After', 'Before', 'Start']);
  });

  it('folds blank campaign names into one bucket and keeps case apart', async () => {
    const id = await newClient('Asia/Dubai');
    const at = new Date('2026-11-20T08:00:00.000Z');
    await addLead(id, { at, campaign: null });
    await addLead(id, { at, campaign: '' });
    await addLead(id, { at, campaign: '   ' });
    await addLead(id, { at, campaign: 'Foo', status: 'sql' });
    await addLead(id, { at, campaign: ' Foo ', status: 'mql' });
    await addLead(id, { at, campaign: 'foo' });

    const got = await getBreakdown(staff, id, 30, NOW);
    expect(got.byCampaign).toMatchObject([
      { campaign: null, leads: 3, mql: 0, sql: 0, sqlRate: 0 },
      { campaign: 'Foo', leads: 2, mql: 1, sql: 1, sqlRate: 0.5 },
      { campaign: 'foo', leads: 1, mql: 0, sql: 0, sqlRate: 0 },
    ]);
  });

  it('ignores a test lead for staff and for the client', async () => {
    const id = await newClient('Asia/Dubai');
    const at = new Date('2026-11-25T06:00:00.000Z');
    await addLead(id, { at, source: 'meta', status: 'sql', campaign: 'Real' });
    await addLead(id, { at, source: 'website', status: 'sql', campaign: 'Secret', isTest: true });
    const user = await seedUser({ role: 'client', projectId: id });
    const client = session(user.id, 'client', [id]);

    for (const who of [staff, client]) {
      const got = await getBreakdown(who, id, 7, NOW);
      expect(got.bySource).toMatchObject([
        { source: 'meta', leads: 1, mql: 0, sql: 1, sqlRate: 1 },
      ]);
      expect(got.byCampaign).toMatchObject([
        { campaign: 'Real', leads: 1, mql: 0, sql: 1, sqlRate: 1 },
      ]);
    }
  });

  it('a custom range and a source narrow every row, and count new and not qualified', async () => {
    const id = await newClient('Asia/Dubai');
    const day = new Date('2026-11-10T08:00:00.000Z');
    await addLead(id, { at: day, status: 'new', campaign: 'A', source: 'meta' });
    await addLead(id, { at: day, status: 'not_qualified', campaign: 'A', source: 'google' });
    await addLead(id, {
      at: new Date('2026-11-20T08:00:00.000Z'),
      status: 'mql',
      campaign: 'B',
      source: 'website',
    });

    const got = await getBreakdown(staff, id, 30, NOW, { from: '2026-11-09', to: '2026-11-11' });
    expect(got).toMatchObject({ custom: true, from: '2026-11-09', to: '2026-11-11' });
    expect(got.bySource.map((r) => r.source).sort()).toEqual(['google', 'meta']);
    expect(got.byCampaign).toMatchObject([{ campaign: 'A', leads: 2, new: 1, notQualified: 1 }]);

    const meta = await getBreakdown(staff, id, 30, NOW, { source: 'meta' });
    expect(meta.custom).toBe(false);
    expect(meta.bySource).toMatchObject([{ source: 'meta', leads: 1, new: 1, mqlRate: 0 }]);
  });

  it('status and campaign filters, totals, the period before, per-day and per-hour counts', async () => {
    const id = await newClient('Asia/Dubai');
    const at = (iso: string) => new Date(iso);
    // NOW is 25 Nov 2026. A 7-day window is 19 to 25 Nov; the 7 days before are 12 to 18 Nov.
    await addLead(id, {
      at: at('2026-11-20T06:30:00.000Z'),
      status: 'sql',
      campaign: 'A',
      source: 'meta',
    }); // 10:30 Dubai
    await addLead(id, {
      at: at('2026-11-20T06:40:00.000Z'),
      status: 'new',
      campaign: 'A',
      source: 'meta',
    });
    await addLead(id, {
      at: at('2026-11-22T10:00:00.000Z'),
      status: 'mql',
      campaign: null,
      source: 'google',
    });
    await addLead(id, {
      at: at('2026-11-14T10:00:00.000Z'),
      status: 'sql',
      campaign: 'A',
      source: 'meta',
    }); // before

    const all = await getBreakdown(staff, id, 7, NOW);
    expect(all.totals).toMatchObject({ leads: 3, new: 1, mql: 1, sql: 1, notQualified: 0 });
    expect(all.totals.sqlRate).toBeCloseTo(1 / 3);
    expect(all.previous).toEqual({ leads: 1, mql: 0, sql: 1, notQualified: 0 });
    expect(all.previousPerDay).toHaveLength(7);
    expect(all.previousPerDay.reduce((a, b) => a + b, 0)).toBe(1);
    expect(all.perDay).toHaveLength(7);
    expect(all.perDay.find((d) => d.date === '2026-11-20')?.count).toBe(2);
    expect(all.byHour[10]).toBe(2);
    expect(all.byHour.reduce((a, b) => a + b, 0)).toBe(3);
    expect(all.campaigns).toEqual(['A']);

    const sqlOnly = await getBreakdown(staff, id, 7, NOW, { status: 'sql' });
    expect(sqlOnly.totals.leads).toBe(1);
    expect(sqlOnly.campaigns).toEqual(['A']); // the list ignores the filters
    const noCampaign = await getBreakdown(staff, id, 7, NOW, { campaign: '__none__' });
    expect(noCampaign.totals.leads).toBe(1);
    const camp = await getBreakdown(staff, id, 7, NOW, { campaign: 'A' });
    expect(camp.totals.leads).toBe(2);
    expect(camp.previous.leads).toBe(1);
    const empty = await getBreakdown(staff, id, 15, NOW, { source: 'tiktok' });
    expect(empty.totals).toMatchObject({ leads: 0, mqlRate: null, sqlRate: null });
  });

  it('an empty project is empty arrays, not 404; a missing project is 404', async () => {
    const id = await newClient('Asia/Dubai');
    const empty = await getBreakdown(staff, id, 30, NOW);
    expect(empty.bySource).toEqual([]);
    expect(empty.byCampaign).toEqual([]);
    expect(empty.from).toBe('2026-10-27');
    await expect(getBreakdown(staff, randomUUID(), 30, NOW)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(getBreakdown(clientLum, id, 30, NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('omitted range is 30 and a bad range is validation', async () => {
    const omitted = await app.inject({
      method: 'GET',
      url: `/reports/breakdown?projectId=${project.lum}`,
      headers: asSession(managerToken),
    });
    expect(omitted.statusCode).toBe(200);
    expect(reportsBreakdown.parse(omitted.json()).range).toBe(30);

    const bad = await app.inject({
      method: 'GET',
      url: `/reports/breakdown?projectId=${project.lum}&range=14`,
      headers: asSession(managerToken),
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('VALIDATION');
  });

  it('a read writes no audit row, and the client body has no staff fields', async () => {
    const counts = async () =>
      (
        await db.query<{ a: number; c: number }>(
          'select (select count(*) from audit_log)::int a, (select count(*) from change_feed)::int c',
        )
      ).rows[0];
    const before = await counts();
    await getBreakdown(staff, project.lum as string, 30, NOW);
    await getBreakdown(clientLum, project.lum as string, 7, NOW);
    expect(await counts()).toEqual(before);

    const id = await newClient('Asia/Dubai');
    // This call goes through HTTP, which reads the real clock. The frozen seed instant
    // (25 Nov 2026) drops out of a live 30-day window on 25 Dec 2026.
    await addLead(id, { at: new Date(), status: 'sql', campaign: 'Shown' });
    const user = await seedUser({ role: 'client', projectId: id });
    const token = (await signIn(app, mail, user.email)).token;
    const res = await app.inject({
      method: 'GET',
      url: `/reports/breakdown?projectId=${id}&range=30`,
      headers: asSession(token),
    });
    expect(res.statusCode).toBe(200);
    expectClientSafe(res.body);
    for (const key of ['medianFirstReplyMin', 'waiting', 'ownerId', 'stageId']) {
      expect(res.body, key).not.toContain(`"${key}"`);
    }
    expect(reportsBreakdown.parse(res.json()).byCampaign[0]?.campaign).toBe('Shown');
  });
});

describe('reports breakdown (R14)', () => {
  it('names campaigns, keeps an id out of the name, and counts weekdays and statuses', async () => {
    const id = await newClient('Asia/Dubai');
    const mon = new Date('2026-11-16T08:00:00.000Z'); // Monday
    const wed = new Date('2026-11-18T08:00:00.000Z'); // Wednesday
    await addLead(id, { at: mon, campaign: 'Spring', status: 'sql' });
    await addLead(id, { at: wed, campaign: '23915047812', source: 'google', status: 'mql' });
    await addLead(id, { at: wed, campaign: '23915047812', source: 'google' });

    const got = await getBreakdown(staff, id, 15, NOW);
    expect(got.byWeekday).toEqual([1, 0, 2, 0, 0, 0, 0]);
    const named = got.byCampaign.find((c) => c.campaign === 'Spring');
    expect(named).toMatchObject({ campaignName: 'Spring', campaignId: null });
    const ided = got.byCampaign.find((c) => c.campaign === '23915047812');
    expect(ided).toMatchObject({ campaignName: null, campaignId: '23915047812', leads: 2 });
    expect(got.byStatus.map((r) => [r.status, r.leads])).toEqual([
      ['new', 1],
      ['mql', 1],
      ['sql', 1],
    ]);
  });

  it('an empty window has zero buckets, null medians and no division by zero', async () => {
    const id = await newClient('Asia/Dubai');
    const got = await getBreakdown(staff, id, 7, NOW);
    expect(got.byWeekday).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(got.response).toEqual({
      medianMin: null,
      p90Min: null,
      replied: 0,
      buckets: { fast: 0, quick: 0, slow: 0, late: 0 },
    });
    expect(got.previous).toEqual({ leads: 0, mql: 0, sql: 0, notQualified: 0 });
    expect(got.previousPerDay).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(got.byStatus).toEqual([]);
    expect(got.byOwner).toEqual([]);
  });

  it('carries the previous period per row, so a zero previous period is a number, not a ratio', async () => {
    const id = await newClient('Asia/Dubai');
    await addLead(id, {
      at: new Date('2026-11-24T08:00:00.000Z'),
      campaign: 'Now',
      source: 'meta',
    });
    await addLead(id, {
      at: new Date('2026-11-24T09:00:00.000Z'),
      campaign: 'Now',
      source: 'meta',
    });
    await addLead(id, {
      at: new Date('2026-11-16T09:00:00.000Z'),
      campaign: 'Now',
      source: 'meta',
    });
    const got = await getBreakdown(staff, id, 7, NOW);
    expect(got.bySource).toMatchObject([{ source: 'meta', leads: 2, previousLeads: 1 }]);
    expect(got.byCampaign).toMatchObject([{ campaign: 'Now', leads: 2, previousLeads: 1 }]);
    const quiet = await getBreakdown(staff, id, 7, NOW, { source: 'tiktok' });
    expect(quiet.previous.leads).toBe(0);
  });

  it('the median first reply matches the Overview, and the buckets add up to the replied leads', async () => {
    for (const key of ['lum', 'fal']) {
      const got = await getBreakdown(staff, project[key] as string, 30, NOW);
      const overview = await getOverview(staff, project[key] as string, NOW);
      expect(got.response.medianMin, key).toBe(overview.kpis.medianFirstReplyMin);
      const { fast, quick, slow, late } = got.response.buckets;
      expect(fast + quick + slow + late, key).toBe(got.response.replied);
      expect(
        got.byWeekday.reduce((a, b) => a + b, 0),
        key,
      ).toBe(got.totals.leads);
      expect(
        got.byStatus.reduce((n, r) => n + r.leads, 0),
        key,
      ).toBe(got.totals.leads);
    }
  });

  it('only staff get the owner rows; the client body has none', async () => {
    const id = await newClient('Asia/Dubai');
    await addLead(id, { at: new Date('2026-11-24T08:00:00.000Z'), campaign: 'Owner test' });
    const staffView = await getBreakdown(staff, id, 7, NOW);
    expect(staffView.byOwner).toEqual([
      expect.objectContaining({ ownerId: null, ownerName: null, leads: 1 }),
    ]);
    const user = await seedUser({ role: 'client', projectId: id });
    const clientView = await getBreakdown(session(user.id, 'client', [id]), id, 7, NOW);
    expect('byOwner' in clientView).toBe(false);
    expect(JSON.stringify(clientView)).not.toContain('ownerName');
  });
});
