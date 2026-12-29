import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { buildPhone, type PhoneRole } from '../../../tests/helpers/mobile.ts';

// M17 S2 and S4 on the phone, as the four people of M13 S2.
let phone: Awaited<ReturnType<typeof buildPhone>>;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
});
afterAll(async () => {
  await db.end();
  await phone.close();
});

const HOURS = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  open: day < 6,
  from: '09:00',
  to: '18:00',
}));

const audits = async (projectId: string, action: string) =>
  Number(
    (
      await db.query('select count(*) as n from audit_log where project_id = $1 and action = $2', [
        projectId,
        action,
      ])
    ).rows[0].n,
  );
const projectRow = async (projectId: string) =>
  (
    await db.query(
      'select timezone, business_hours, website, business_type from projects where id = $1',
      [projectId],
    )
  ).rows[0];
const qualificationRow = async (projectId: string) =>
  (
    await db.query(
      'select mql_definition, sql_definition, reasons from qualification_settings where project_id = $1',
      [projectId],
    )
  ).rows[0];

const STAFF: PhoneRole[] = ['superAdmin', 'manager'];

describe('GET and PUT /m/v1/projects/:projectId/qualification', () => {
  const path = (projectId: string) => `/projects/${projectId}/qualification`;
  const body = (projectId: string, reasons = ['No budget', 'Wrong location']) => ({
    projectId,
    mqlDefinition: ' Has a budget ',
    sqlDefinition: 'Booked a visit',
    reasons,
  });

  it('staff save and read back what the web reads, with one audit row', async () => {
    const { a } = phone.world;
    for (const role of STAFF) {
      const before = await audits(a.projectId, 'qualification.saved');
      const res = await phone.as(role, 'PUT', path(a.projectId), body(a.projectId, ['A', role]));
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({
        mqlDefinition: 'Has a budget',
        sqlDefinition: 'Booked a visit',
        reasons: ['A', role],
      });
      expect((await phone.as(role, 'GET', path(a.projectId))).json()).toEqual(res.json());
      expect(await audits(a.projectId, 'qualification.saved')).toBe(before + 1);
    }
  });

  it('limits and repeats are refused, a body for another client project too, and nothing changes', async () => {
    const { a, b } = phone.world;
    const was = await qualificationRow(a.projectId);
    const before = await audits(a.projectId, 'qualification.saved');
    const refused = [
      body(a.projectId, []),
      body(a.projectId, ['Spam', 'SPAM']),
      body(a.projectId, ['x'.repeat(61)]),
      body(
        a.projectId,
        Array.from({ length: 21 }, (_, i) => `r${i}`),
      ),
      { ...body(a.projectId), mqlDefinition: 'x'.repeat(501) },
      body(b.projectId),
    ];
    for (const sent of refused) {
      const res = await phone.as('manager', 'PUT', path(a.projectId), sent);
      expect(res.statusCode, res.body).toBe(422);
    }
    expect(await qualificationRow(a.projectId)).toEqual(was);
    expect(await audits(a.projectId, 'qualification.saved')).toBe(before);
  });

  it('a client user gets 403 on its own client project and 404 on another, and writes nothing', async () => {
    const { a } = phone.world;
    const was = await qualificationRow(a.projectId);
    const before = await audits(a.projectId, 'qualification.saved');
    for (const [role, status] of [
      ['client', 403],
      ['otherClient', 404],
    ] as const) {
      expect((await phone.as(role, 'GET', path(a.projectId))).statusCode).toBe(status);
      const put = await phone.as(role, 'PUT', path(a.projectId), body(a.projectId));
      expect(put.statusCode).toBe(status);
    }
    expect(await qualificationRow(a.projectId)).toEqual(was);
    expect(await audits(a.projectId, 'qualification.saved')).toBe(before);
  });
});

const WRITES = [
  {
    part: 'settings',
    ok: { timezone: 'Africa/Casablanca', businessHours: HOURS },
    bad: [
      { timezone: 'asia/dubai', businessHours: HOURS },
      { timezone: '+04:00', businessHours: HOURS },
      {
        timezone: 'Asia/Dubai',
        businessHours: HOURS.map((d) => (d.day === 1 ? { ...d, to: '08:00' } : d)),
      },
    ],
    stored: { timezone: 'Africa/Casablanca', business_hours: HOURS },
  },
  {
    part: 'business-type',
    ok: { businessType: 'b2b' },
    bad: [{ businessType: 'b2g' }],
    stored: { business_type: 'b2b' },
  },
  {
    // A name that never resolves: the address is saved, the icon read gives up.
    part: 'website',
    ok: { website: 'https://never-resolves.invalid/path' },
    bad: [{ website: 'http://skyline.ae' }, { website: 'https://10.0.0.1' }],
    stored: { website: 'https://never-resolves.invalid' },
  },
] as const;

describe.each(WRITES)('PATCH /m/v1/projects/:id/$part', ({ part, ok, bad, stored }) => {
  const path = (projectId: string) => `/projects/${projectId}/${part}`;
  const reset = (projectId: string) =>
    db.query(
      `update projects set timezone = 'Asia/Dubai', business_type = 'b2c', website = null where id = $1`,
      [projectId],
    );

  it('staff save, the web reads the same, and one audit row is written', async () => {
    const { a } = phone.world;
    for (const role of STAFF) {
      await reset(a.projectId);
      const before = await audits(a.projectId, 'project.updated');
      const res = await phone.as(role, 'PATCH', path(a.projectId), {
        projectId: a.projectId,
        ...ok,
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(await projectRow(a.projectId)).toMatchObject(stored);
      expect((await phone.as(role, 'GET', `/projects/${a.projectId}`)).json()).toEqual(res.json());
      expect(await audits(a.projectId, 'project.updated')).toBe(before + 1);
    }
  });

  it('refused requests write nothing', async () => {
    const { a, b } = phone.world;
    await reset(a.projectId);
    const was = await projectRow(a.projectId);
    const wasB = await projectRow(b.projectId);
    const before = await audits(a.projectId, 'project.updated');
    const send = (role: PhoneRole, pathId: string, body: object) =>
      phone.as(role, 'PATCH', path(pathId), body);
    const good = { projectId: a.projectId, ...ok };
    for (const extra of bad) {
      expect((await send('manager', a.projectId, { ...good, ...extra })).statusCode).toBe(422);
    }
    // project A's id used through project B's path, and B's through A's
    expect((await send('manager', b.projectId, good)).statusCode).toBe(404);
    expect((await send('manager', a.projectId, { ...good, projectId: b.projectId })).statusCode).toBe(
      404,
    );
    expect((await send('client', a.projectId, good)).statusCode).toBe(403);
    expect((await send('otherClient', a.projectId, good)).statusCode).toBe(404);
    expect(await projectRow(a.projectId)).toEqual(was);
    expect(await projectRow(b.projectId)).toEqual(wasB);
    expect(await audits(a.projectId, 'project.updated')).toBe(before);
  });
});
