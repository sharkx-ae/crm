import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSuperAdmin, rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  type Mail,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import {
  type BusinessHoursDay,
  projectDetail,
  projectsHomeResponse,
} from '../../contracts/projects.ts';
import { getPool } from '../../db/index.ts';
import { buildSeed, summarise } from '../../db/seed/build.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { rateKey } from '../../lib/rate-limit/index.ts';
import { DEFAULT_STAGES, nameFromEmail, updateProjectWebsite } from './create.ts';
import { settleFavicons } from './favicon.ts';
import { projectsHome } from './home.ts';

const expected = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
  clients: Record<string, { newToday: number; unreplied: number; overdueTasks: number }>;
};
const NOW = new Date(expected.now);

let app: FastifyInstance;
let mail: Mail;
let superToken: string;
let managerToken: string;
let clientToken: string;
let staff: ResolvedSession;
let lumiere: string;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: NOW });
  const built = await buildTestApp();
  app = built.app;
  mail = built.mail;
  const superId = await ensureSuperAdmin();
  superToken = (await signInSuperAdmin(app, mail)).token;
  managerToken = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
  lumiere = (await db.query("select id from projects where name = 'Lumière Aesthetics'")).rows[0]
    .id;
  clientToken = (
    await signIn(app, mail, (await seedUser({ role: 'client', projectId: lumiere })).email)
  ).token;
  staff = {
    userId: superId,
    role: 'super_admin',
    projectIds: [],
    locale: 'en',
    stage: 'active',
    sessionId: 'test',
    name: 'Super',
    email: 'super-admin@test.local',
  };
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => app.inject({ method, url, headers: asSession(token), payload });

describe('clients home (GET /projects)', () => {
  it('every number matches the hand-checked seed numbers for the frozen now', async () => {
    const home = await projectsHome(staff, undefined, NOW);
    for (const c of CLIENTS) {
      const row = home.rows.find((r) => r.name === c.name);
      const e = expected.clients[c.key];
      expect(
        { newToday: row?.newToday, unreplied: row?.unreplied, overdue: row?.overdue },
        c.name,
      ).toEqual({
        newToday: e?.newToday,
        unreplied: e?.unreplied,
        overdue: e?.overdueTasks,
      });
    }
  });

  it('last 7 days, last 28 days and all-time leads match a plain count of non-test leads', async () => {
    const home = await projectsHome(staff, undefined, NOW);
    const { rows } = await getPool().query<{
      id: string;
      d7: number;
      d28: number;
      total: number;
    }>(
      `select p.id,
         count(*) filter (where l.created_at >= ((date_trunc('day', $1::timestamptz at time zone p.timezone) - interval '6 days') at time zone p.timezone))::int as d7,
         count(*) filter (where l.created_at >= ((date_trunc('day', $1::timestamptz at time zone p.timezone) - interval '27 days') at time zone p.timezone))::int as d28,
         count(l.id)::int as total
       from projects p left join leads l on l.project_id = p.id and not l.is_test
       group by p.id`,
      [NOW.toISOString()],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const w of rows) {
      const r = home.rows.find((x) => x.id === w.id);
      expect({ d7: r?.leads7d, d28: r?.leads28d, all: r?.leadsAll }, w.id).toEqual({
        d7: w.d7,
        d28: w.d28,
        all: w.total,
      });
      expect(r?.newToday ?? 0).toBeLessThanOrEqual(r?.leads7d ?? 0);
      expect(r?.leads7d ?? 0).toBeLessThanOrEqual(r?.leads28d ?? 0);
      expect(r?.leads28d ?? 0).toBeLessThanOrEqual(r?.leadsAll ?? 0);
    }
  });

  it("new today follows each client's time zone", async () => {
    // 21:30 UTC is 01:30 the next day in Dubai, so the previous day's leads have rolled off.
    const late = new Date(NOW.getTime() + 11.5 * 3_600_000);
    const want = summarise(buildSeed(NOW), late);
    const home = await projectsHome(staff, undefined, late);
    for (const c of CLIENTS) {
      expect(home.rows.find((r) => r.name === c.name)?.newToday, c.name).toBe(
        want[c.key]?.newToday,
      );
    }
    expect(want.lum?.newToday).toBe(0);
    expect(CLIENTS.every((c) => c.timezone === 'Asia/Dubai')).toBe(true);
  });

  it('totals add up, count connections to fix, and ignore the search', async () => {
    const all = await projectsHome(staff, undefined, NOW);
    const sumOf = (k: 'newToday' | 'unreplied' | 'overdueTasks') =>
      Object.values(expected.clients).reduce((n, c) => n + c[k], 0);
    // Seed mix: Nova WhatsApp + Google need attention, Falcon Google broken.
    expect(all.totals).toEqual({
      newToday: sumOf('newToday'),
      unreplied: sumOf('unreplied'),
      overdue: sumOf('overdueTasks'),
      toFix: 3,
    });
    const byName = await projectsHome(staff, 'nova', NOW);
    expect(byName.rows.map((r) => r.name)).toEqual(['Nova Skin']);
    expect((await projectsHome(staff, 'no such client', NOW)).rows).toEqual([]);
    const byCity = await projectsHome(staff, 'business bay', NOW);
    expect(byCity.rows.map((r) => r.name)).toEqual(['Nova Skin']);
    expect(byCity.totals).toEqual(all.totals);
  });

  it('rows are sorted by new today, then unreplied; dots come in a fixed order', async () => {
    const { rows } = await projectsHome(staff, undefined, NOW);
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1];
      const b = rows[i];
      if (!a || !b) continue;
      expect(
        a.newToday > b.newToday || (a.newToday === b.newToday && a.unreplied >= b.unreplied),
      ).toBe(true);
    }
    expect(rows[0]?.integrations.map((i) => i.platform)).toEqual([
      'whatsapp',
      'meta',
      'google',
      'tiktok',
      'linkedin',
      'snapchat',
      'website',
    ]);
  });

  it('staff reach it over HTTP; a client user is refused', async () => {
    const res = await call('GET', '/projects?q=pearl', managerToken);
    expect(res.statusCode).toBe(200);
    expect(projectsHomeResponse.parse(res.json()).rows.map((r) => r.name)).toEqual([
      'Pearl Derma Clinic',
    ]);
    expect((await call('GET', '/projects', clientToken)).statusCode).toBe(403);
  });

  // F13a S4: the agency view's definitions hold when a test lead has an unanswered chat and an overdue task.
  it("a test lead's unreplied chat and overdue task count nowhere", async () => {
    const { rows } = await db.query<{ id: string; contact_id: string }>(
      'select id, contact_id from leads where project_id = $1 and is_test',
      [lumiere],
    );
    const testLead = rows[0];
    if (!testLead) throw new Error('the seed has a test lead in Lumière');
    const number = await db.query<{ id: string }>(
      'select id from wa_numbers where project_id = $1 limit 1',
      [lumiere],
    );
    // The seed gives test leads no chat, so this is the test lead's only conversation.
    const conv = await db.query<{ id: string }>(
      `insert into wa_conversations (project_id, number_id, contact_id) values ($1, $2, $3) returning id`,
      [lumiere, number.rows[0]?.id, testLead.contact_id],
    );
    const convId = conv.rows[0]?.id;
    const task = await db.query<{ id: string }>(
      `insert into tasks (project_id, lead_id, assignee_id, title, due_at)
       values ($1, $2, $3, 'Call back', $4) returning id`,
      [lumiere, testLead.id, staff.userId, new Date(NOW.getTime() - 3_600_000)],
    );
    try {
      await db.query(
        `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, ts)
         values ($1, $2, $3, 'in', 'customer', $4)`,
        [lumiere, convId, `f13a-test-${Date.now()}`, new Date(NOW.getTime() - 60_000)],
      );
      const row = (await projectsHome(staff, undefined, NOW)).rows.find((r) => r.id === lumiere);
      expect({ unreplied: row?.unreplied, overdue: row?.overdue }).toEqual({
        unreplied: expected.clients.lum?.unreplied,
        overdue: expected.clients.lum?.overdueTasks,
      });
    } finally {
      // Leave the seed as the next tests expect it (the conversation's messages go with it).
      await db.query('delete from tasks where id = $1', [task.rows[0]?.id]);
      await db.query('delete from wa_conversations where id = $1', [convId]);
    }
  });
});

describe('create client (POST /projects)', () => {
  const body = (name: string, email: string) => ({
    name,
    city: 'Morocco',
    industry: 'Dental clinic',
    firstUser: { email },
  });

  it('creates the client, its six stages and the invite in one go, with two audit rows', async () => {
    const res = await call(
      'POST',
      '/projects',
      superToken,
      body('Marina Dental', 'sara.idrissi@marina.test'),
    );
    expect(res.statusCode).toBe(200);
    const { projectId } = res.json() as { projectId: string };

    const p = (
      await db.query('select timezone, business_hours, color from projects where id = $1', [
        projectId,
      ])
    ).rows[0];
    expect(p.timezone).toBe('Africa/Casablanca');
    expect(
      (p.business_hours as BusinessHoursDay[]).filter((d) => d.open).map((d) => d.day),
    ).toEqual([1, 2, 3, 4, 5]);
    const stages = await db.query(
      'select name from pipeline_stages where project_id = $1 order by position',
      [projectId],
    );
    expect(stages.rows.map((r) => r.name)).toEqual(DEFAULT_STAGES);

    const user = (
      await db.query(
        'select u.name, u.status from users u join project_members m on m.user_id = u.id where m.project_id = $1',
        [projectId],
      )
    ).rows[0];
    // D3: no name field; the invite name comes from the email.
    expect(user).toEqual({ name: 'Sara Idrissi', status: 'invited' });
    expect(
      mail.sent.some((m) => m.template === 'invite' && m.to === 'sara.idrissi@marina.test'),
    ).toBe(true);

    const audits = await db.query(
      'select action from audit_log where project_id = $1 order by action',
      [projectId],
    );
    expect(audits.rows.map((r) => r.action)).toEqual(['project.created', 'user.invited']);

    // A client without any data shows zeros and seven grey dots on the Clients home, never an error.
    const row = (await projectsHome(staff, 'marina', NOW)).rows.find((r) => r.id === projectId);
    expect(row).toMatchObject({ newToday: 0, unreplied: 0, overdue: 0 });
    expect(row?.integrations.map((i) => i.status)).toEqual(Array(7).fill('not_connected'));
  });

  it('a failed invite email after the commit still answers the new client, and is reported', async () => {
    setEmailTransport({
      send: async () => {
        throw new Error('provider down');
      },
    });
    try {
      const res = await call(
        'POST',
        '/projects',
        superToken,
        body('Harbour Dental', 'owner@harbour.test'),
      );
      expect(res.statusCode).toBe(200);
      const { projectId } = res.json() as { projectId: string };
      expect(
        (await db.query('select count(*) n from projects where id = $1', [projectId])).rows[0].n,
      ).toBe('1');
      const logged = await db.query(
        "select context from error_log where fingerprint = 'api:/projects:invite_delivery'",
      );
      expect(logged.rows.some((r) => r.context.projectId === projectId)).toBe(true);
    } finally {
      setEmailTransport(mail);
    }
  });

  it('a duplicate name (any case) is 409', async () => {
    const res = await call(
      'POST',
      '/projects',
      superToken,
      body('lumière aesthetics', 'new@x.test'),
    );
    expect(res.statusCode).toBe(409);
  });

  it('the email of a manager or a disabled client user is 409 and leaves nothing behind', async () => {
    const manager = await seedUser({ role: 'manager' });
    const disabled = await seedUser({ role: 'client', status: 'disabled', projectId: lumiere });
    const before = Number((await db.query('select count(*) n from projects')).rows[0].n);
    const sent = mail.sent.length;
    for (const { email } of [manager, disabled]) {
      const res = await call('POST', '/projects', superToken, body('Rollback Clinic', email));
      expect(res.statusCode).toBe(409);
    }
    expect(mail.sent.length).toBe(sent);
    expect(Number((await db.query('select count(*) n from projects')).rows[0].n)).toBe(before);
    expect(
      (await db.query("select count(*) n from projects where name = 'Rollback Clinic'")).rows[0].n,
    ).toBe('0');
  });

  it('an active client user of another project joins the new one with their own account (R17)', async () => {
    const c = await seedUser({ role: 'client', projectId: lumiere });
    const res = await call('POST', '/projects', superToken, body('Second Clinic', c.email));
    expect(res.statusCode).toBe(200);
    expect(res.json().firstUserStatus).toBe('active');
    const { rows } = await db.query(
      'select m.project_id, u.status from project_members m join users u on u.id = m.user_id where u.email = $1 order by m.created_at',
      [c.email],
    );
    expect(rows).toEqual([
      { project_id: lumiere, status: 'active' },
      { project_id: res.json().projectId, status: 'active' },
    ]);
    expect(mail.sent.filter((m) => m.to === c.email).map((m) => m.template)).toEqual([
      'project_access',
    ]);
  });

  it('a manager cannot create a client; bad input is 422', async () => {
    expect(
      (await call('POST', '/projects', managerToken, body('Manager Clinic', 'm@x.test')))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await call('POST', '/projects', managerToken, {
          name: 'Manager Quiet',
          city: 'Dubai',
          industry: 'Clinic',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await call('POST', '/projects', superToken, { name: '', city: 'Paris' })).statusCode,
    ).toBe(422);
    expect(
      (
        await call('POST', '/projects', superToken, {
          name: 'Empty First',
          city: 'Dubai',
          industry: 'Clinic',
          firstUser: {},
        })
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await call('POST', '/projects', superToken, {
          name: 'Bad Email',
          city: 'Dubai',
          industry: 'Clinic',
          firstUser: { email: 'not-an-email' },
        })
      ).statusCode,
    ).toBe(422);
  });

  it('creates a project with no first user, then accepts an invite afterwards', async () => {
    const actorKey = rateKey('invite_actor', staff.userId);
    const charged = async () =>
      Number(
        (
          await db.query('select coalesce(sum(count), 0) n from rate_limits where key = $1', [
            actorKey,
          ])
        ).rows[0].n,
      );
    const beforeCharge = await charged();
    const beforeMail = mail.sent.length;
    const res = await call('POST', '/projects', superToken, {
      name: 'Quiet Clinic',
      city: 'Dubai',
      industry: 'Clinic',
    });
    expect(res.statusCode).toBe(200);
    const { projectId } = res.json() as { projectId: string };

    const stages = await db.query(
      'select name from pipeline_stages where project_id = $1 order by position',
      [projectId],
    );
    expect(stages.rows.map((r) => r.name)).toEqual(DEFAULT_STAGES);
    expect(
      Number(
        (
          await db.query('select count(*) n from qualification_settings where project_id = $1', [
            projectId,
          ])
        ).rows[0].n,
      ),
    ).toBe(1);
    expect(
      Number(
        (
          await db.query('select count(*) n from conversion_mappings where project_id = $1', [
            projectId,
          ])
        ).rows[0].n,
      ),
    ).toBeGreaterThan(0);
    expect(
      Number(
        (
          await db.query('select count(*) n from project_members where project_id = $1', [
            projectId,
          ])
        ).rows[0].n,
      ),
    ).toBe(0);
    expect(
      Number(
        (
          await db.query(
            'select count(*) n from users u join project_members m on m.user_id = u.id where m.project_id = $1',
            [projectId],
          )
        ).rows[0].n,
      ),
    ).toBe(0);
    const audits = await db.query(
      'select action from audit_log where project_id = $1 order by action',
      [projectId],
    );
    expect(audits.rows.map((r) => r.action)).toEqual(['project.created']);
    expect(mail.sent.length).toBe(beforeMail);
    expect(await charged()).toBe(beforeCharge);

    const invite = await call('POST', '/users/invite', superToken, {
      kind: 'client',
      projectId,
      email: 'later.user@quiet.test',
      name: 'Later User',
    });
    expect(invite.statusCode).toBe(200);
    expect(
      (
        await db.query(
          'select u.email, u.status from users u join project_members m on m.user_id = u.id where m.project_id = $1',
          [projectId],
        )
      ).rows,
    ).toEqual([{ email: 'later.user@quiet.test', status: 'invited' }]);
    expect(mail.sent.some((m) => m.template === 'invite' && m.to === 'later.user@quiet.test')).toBe(
      true,
    );
  });
});

describe('client settings (PATCH /projects/:id/settings)', () => {
  const week = (openDays: number[], from = '10:00', to = '19:00') =>
    [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: openDays.includes(day), from, to }));

  it('staff save the zone and seven days; the detail returns them; audited once', async () => {
    const res = await call('PATCH', `/projects/${lumiere}/settings`, managerToken, {
      projectId: lumiere,
      timezone: 'Africa/Casablanca',
      businessHours: week([1, 2, 3, 4, 6]),
    });
    expect(res.statusCode).toBe(200);
    const detail = projectDetail.parse(res.json());
    expect(detail.timezone).toBe('Africa/Casablanca');
    expect(detail.businessHours.filter((d) => d.open).map((d) => d.day)).toEqual([1, 2, 3, 4, 6]);
    const audits = await db.query(
      "select count(*) n from audit_log where entity_id = $1 and action = 'project.updated'",
      [lumiere],
    );
    expect(Number(audits.rows[0].n)).toBe(1);
  });

  it('closing before opening, a bad zone or six days are 422', async () => {
    const bad = (businessHours: unknown, timezone = 'Asia/Dubai') =>
      call('PATCH', `/projects/${lumiere}/settings`, managerToken, {
        projectId: lumiere,
        timezone,
        businessHours,
      });
    expect((await bad(week([1], '18:00', '09:00'))).statusCode).toBe(422);
    expect((await bad(week([1]), 'Mars/Olympus')).statusCode).toBe(422);
    expect((await bad(week([1]).slice(0, 6))).statusCode).toBe(422);
  });

  it('a client user cannot change settings; a path/body mismatch is 404', async () => {
    const body = { projectId: lumiere, timezone: 'Asia/Dubai', businessHours: week([1]) };
    expect(
      (await call('PATCH', `/projects/${lumiere}/settings`, clientToken, body)).statusCode,
    ).toBe(403);
    const other = (await db.query("select id from projects where name = 'Pearl Derma Clinic'"))
      .rows[0].id;
    expect(
      (await call('PATCH', `/projects/${other}/settings`, managerToken, body)).statusCode,
    ).toBe(404);
  });
});

describe('nameFromEmail', () => {
  it('turns the local part into a readable name', () => {
    expect(nameFromEmail('lina.haddad@clinic.ae')).toBe('Lina Haddad');
    expect(nameFromEmail('omar_farouk+crm@x.ae')).toBe('Omar Farouk');
    expect(nameFromEmail('info@clinic.ae')).toBe('Info');
    expect(nameFromEmail('12345@x.ae')).toBe('12345');
  });
});

describe('edit client details', () => {
  const payload = (id: string, over: object = {}) => ({
    projectId: id,
    name: 'Lumière Aesthetics',
    city: 'Dubai',
    industry: 'Aesthetic clinic',
    ...over,
  });

  it('a manager edits name, city and industry; hours, zone and website stay', async () => {
    const before = (await call('GET', `/projects/${lumiere}`, managerToken)).json();
    const res = await call(
      'PATCH',
      `/projects/${lumiere}/details`,
      managerToken,
      payload(lumiere, { industry: 'Medical aesthetics', city: 'Abu Dhabi' }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ industry: 'Medical aesthetics', city: 'Abu Dhabi' });
    expect(res.json().timezone).toBe(before.timezone);
    expect(res.json().businessHours).toEqual(before.businessHours);
    expect(res.json().website).toBe(before.website);
    const meta = (
      await db.query(
        "select meta from audit_log where project_id = $1 and action = 'project.updated' order by at desc limit 1",
        [lumiere],
      )
    ).rows[0].meta;
    expect(meta).toEqual({ details: true, city: 'Abu Dhabi' });
    await call(
      'PATCH',
      `/projects/${lumiere}/details`,
      managerToken,
      payload(lumiere, { industry: 'Aesthetic clinic' }),
    );
  });

  it('refuses a name another client has (409), an empty field (422), a client user (403) and a mismatched id (404)', async () => {
    const other = (await db.query('select name from projects where id <> $1 limit 1', [lumiere]))
      .rows[0].name as string;
    const taken = await call(
      'PATCH',
      `/projects/${lumiere}/details`,
      managerToken,
      payload(lumiere, { name: other.toUpperCase() }),
    );
    expect(taken.statusCode).toBe(409);
    expect(
      (
        await call(
          'PATCH',
          `/projects/${lumiere}/details`,
          managerToken,
          payload(lumiere, { industry: ' ' }),
        )
      ).statusCode,
    ).toBe(422);
    expect(
      (await call('PATCH', `/projects/${lumiere}/details`, clientToken, payload(lumiere)))
        .statusCode,
    ).toBe(403);
    const otherId = (await db.query('select id from projects where id <> $1 limit 1', [lumiere]))
      .rows[0].id;
    expect(
      (await call('PATCH', `/projects/${otherId}/details`, managerToken, payload(lumiere)))
        .statusCode,
    ).toBe(404);
  });
});

describe('client website and icon (R5 S1)', () => {
  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(30, 7),
  ]);
  const deps = {
    resolve: async () => ['93.184.216.34'],
    get: async ({ path }: { path: string }) =>
      path === '/'
        ? {
            status: 200,
            headers: {},
            body: Buffer.from('<link rel="icon" href="/i.png">'),
            truncated: false,
          }
        : { status: 200, headers: {}, body: PNG, truncated: false },
  };
  const create = (name: string, website?: string) =>
    call('POST', '/projects', superToken, {
      name,
      city: 'Dubai',
      industry: 'Dental clinic',
      firstUser: { email: `owner@${name.toLowerCase().replace(/\W+/g, '')}.test` },
      ...(website === undefined ? {} : { website }),
    });

  it('creates a client with no website exactly as before', async () => {
    const res = await create('R5 Plain Clinic');
    expect(res.statusCode).toBe(200);
    const { projectId } = res.json() as { projectId: string };
    const p = (await db.query('select website, favicon from projects where id = $1', [projectId]))
      .rows[0];
    expect(p).toEqual({ website: null, favicon: null });
    const opt = (await call('GET', '/projects/options', superToken))
      .json()
      .options.find((o: { id: string }) => o.id === projectId);
    expect(opt).toMatchObject({ hasFavicon: false, faviconAt: null });
  });

  it('stores the origin only, answers without waiting, and still saves when the icon cannot be read', async () => {
    const res = await create('R5 Site Clinic', 'https://Nope-Clinic.invalid/some/path?x=1');
    expect(res.statusCode).toBe(200);
    const { projectId } = res.json() as { projectId: string };
    await settleFavicons();
    const p = (await db.query('select website, favicon from projects where id = $1', [projectId]))
      .rows[0];
    expect(p).toEqual({ website: 'https://nope-clinic.invalid', favicon: null });
    expect(
      Number(
        (
          await db.query('select count(*)::int n from project_members where project_id = $1', [
            projectId,
          ])
        ).rows[0].n,
      ),
    ).toBe(1);
  });

  it.each([
    'http://client.ae',
    'https://127.0.0.1',
    'https://localhost',
    'client',
    'https://u:p@client.ae',
    'https://[::1]',
    'ftp://client.ae',
  ])('rejects %s with 422 and creates nothing', async (site) => {
    const name = `R5 Bad ${Math.random().toString(36).slice(2, 8)}`;
    const res = await create(name, site);
    expect(res.statusCode).toBe(422);
    expect(
      Number(
        (await db.query('select count(*)::int n from projects where name = $1', [name])).rows[0].n,
      ),
    ).toBe(0);
  });

  it('stores the origin only: no port, path or query, host lowercased', async () => {
    const res = await call('PATCH', `/projects/${lumiere}/website`, managerToken, {
      projectId: lumiere,
      website: 'https://Nope.INVALID:8443/a/b?x=1',
    });
    expect(res.json().website).toBe('https://nope.invalid');
  });

  it('a manager still cannot create a client', async () => {
    const res = await call('POST', '/projects', managerToken, {
      name: 'R5 Manager Try',
      city: 'Dubai',
      industry: 'x',
      firstUser: { email: 'a@b.test' },
      website: 'https://client.ae',
    });
    expect(res.statusCode).toBe(403);
  });

  it('a manager sets the website (icon stored), reads it back, and clears it', async () => {
    const saved = await updateProjectWebsite(
      staff,
      lumiere,
      { projectId: lumiere, website: 'https://lumiere.ae' },
      { faviconDeps: deps },
    );
    expect(saved).toMatchObject({ website: 'https://lumiere.ae', hasFavicon: true });
    const icon = await call('GET', `/projects/${lumiere}/favicon`, clientToken);
    expect(icon.statusCode).toBe(200);
    expect(icon.json()).toEqual({ mediaType: 'image/png', bytes: PNG.toString('base64') });

    const cleared = await call('PATCH', `/projects/${lumiere}/website`, managerToken, {
      projectId: lumiere,
      website: '',
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ website: null, hasFavicon: false, faviconAt: null });
    expect((await call('GET', `/projects/${lumiere}/favicon`, managerToken)).statusCode).toBe(404);
    const meta = (
      await db.query(
        "select meta from audit_log where project_id = $1 and action = 'project.updated' order by at desc limit 2",
        [lumiere],
      )
    ).rows.map((r) => r.meta);
    expect(meta).toEqual([{ website: false }, { website: true }]);
  });

  it('saving a site whose icon cannot be read keeps the site, drops the old icon', async () => {
    const res = await call('PATCH', `/projects/${lumiere}/website`, managerToken, {
      projectId: lumiere,
      website: 'https://never-resolves.invalid',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      website: 'https://never-resolves.invalid',
      hasFavicon: false,
    });
  });

  it('refuses a bad website, a mismatched path and a client user, and changes nothing', async () => {
    const before = (await call('GET', `/projects/${lumiere}`, managerToken)).json().website;
    for (const website of ['http://x.ae', 'https://10.0.0.1']) {
      const r = await call('PATCH', `/projects/${lumiere}/website`, managerToken, {
        projectId: lumiere,
        website,
      });
      expect(r.statusCode).toBe(422);
    }
    const other = (
      await db.query("select id from projects where name <> 'Lumière Aesthetics' limit 1")
    ).rows[0].id;
    expect(
      (
        await call('PATCH', `/projects/${other}/website`, managerToken, {
          projectId: lumiere,
          website: null,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call('PATCH', `/projects/${lumiere}/website`, clientToken, {
          projectId: lumiere,
          website: null,
        })
      ).statusCode,
    ).toBe(403);
    expect((await call('GET', `/projects/${lumiere}`, managerToken)).json().website).toBe(before);
  });

  it('a client user gets 404 for another client’s icon', async () => {
    const other = (
      await db.query("select id from projects where name <> 'Lumière Aesthetics' limit 1")
    ).rows[0].id;
    expect((await call('GET', `/projects/${other}/favicon`, clientToken)).statusCode).toBe(404);
  });

  it('the clients home row carries hasFavicon and faviconAt', async () => {
    await updateProjectWebsite(
      staff,
      lumiere,
      { projectId: lumiere, website: 'https://lumiere.ae' },
      { faviconDeps: deps },
    );
    const home = await projectsHome(staff, undefined, NOW);
    const row = home.rows.find((r) => r.id === lumiere);
    expect(row?.hasFavicon).toBe(true);
    expect(row?.faviconAt).toMatch(/^\d{4}-/);
    expect(projectsHomeResponse.safeParse(home).success).toBe(true);
  });
});
