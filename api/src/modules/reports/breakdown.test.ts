import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSuperAdmin, rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { reportsBreakdown } from '../../contracts/reports.ts';
import { getPool } from '../../db/index.ts';
import { buildSeed, type SeedLead } from '../../db/seed/build.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { getBreakdown } from './breakdown.ts';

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
