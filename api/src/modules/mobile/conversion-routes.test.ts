import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { buildPhone } from '../../../tests/helpers/mobile.ts';
import type {
  ConversionEventsPage,
  ConversionMappingsResponse,
} from '../../contracts/conversion.ts';

// M17 S3: the mapping table and the log on the phone, as the four people of M13 S2. Fake names only.
let phone: Awaited<ReturnType<typeof buildPhone>>;
const db = rawClient();
const events: string[] = [];

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
  const { a } = phone.world;
  // The seeded world has its own event; only the three below are wanted here.
  await db.query('delete from conversion_events where project_id = $1', [a.projectId]);
  for (const [i, state] of ['sent', 'failed', 'skipped'].entries()) {
    const { rows } = await db.query(
      `insert into conversion_events (project_id, lead_id, status, status_seq, platform, state, attempts, last_error, created_at)
       values ($1, $2, 'mql', $3, 'meta', $4, 1, $5, $6) returning id`,
      [
        a.projectId,
        a.leadId,
        i + 100,
        state,
        state === 'sent' ? null : 'no dataset',
        new Date(Date.UTC(2026, 10, 1, 10, i)).toISOString(),
      ],
    );
    events.push(rows[0].id);
  }
});
afterAll(async () => {
  await db.end();
  await phone.close();
});
beforeEach(async () => {
  await db.query('delete from conversion_mappings where project_id = any($1)', [
    [phone.world.a.projectId, phone.world.b.projectId],
  ]);
});

const mappingsPath = (projectId: string) => `/projects/${projectId}/conversion/mappings`;
const logPath = (projectId: string, query = '') =>
  `/projects/${projectId}/conversion-events${query}`;
const body = { metaEvent: 'Qualified on the phone', googleEvent: '123456', enabled: true };

const written = async (projectId: string) => ({
  rows: (
    await db.query(
      'select status, meta_event, google_event, enabled from conversion_mappings where project_id = $1',
      [projectId],
    )
  ).rows,
  audits: Number(
    (
      await db.query(
        "select count(*) as n from audit_log where action = 'conversion.mapping_saved' and project_id = $1",
        [projectId],
      )
    ).rows[0].n,
  ),
});

describe('PUT /m/v1/projects/:projectId/conversion/mappings/:status', () => {
  it('staff save one status: that row only, one audit row, and the list shows it', async () => {
    const { a } = phone.world;
    for (const role of ['superAdmin', 'manager'] as const) {
      const before = (await written(a.projectId)).audits;
      const res = await phone.as(role, 'PUT', `${mappingsPath(a.projectId)}/mql`, body);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({ status: 'mql', ...body });
      const after = await written(a.projectId);
      expect(after.audits).toBe(before + 1);
      expect(after.rows).toEqual([
        { status: 'mql', meta_event: body.metaEvent, google_event: '123456', enabled: true },
      ]);
      const list = (
        await phone.as(role, 'GET', mappingsPath(a.projectId))
      ).json() as ConversionMappingsResponse;
      expect(list.items.map((m) => [m.status, m.metaEvent, m.enabled])).toEqual([
        ['new', null, false],
        ['mql', body.metaEvent, true],
        ['sql', null, false],
        ['not_qualified', null, false],
      ]);
    }
  });

  it('a client user is refused (403 own, 404 another) and nothing is written or audited', async () => {
    const { a } = phone.world;
    const before = await written(a.projectId);
    const path = `${mappingsPath(a.projectId)}/mql`;
    expect((await phone.as('client', 'PUT', path, body)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'PUT', path, body)).statusCode).toBe(404);
    expect(await written(a.projectId)).toEqual(before);
  });

  it('a bad event name, id, status or client project is refused and writes nothing', async () => {
    const { a } = phone.world;
    const before = await written(a.projectId);
    const put = (status: string, patch: object, projectId = a.projectId) =>
      phone.as('manager', 'PUT', `${mappingsPath(projectId)}/${status}`, { ...body, ...patch });
    expect((await put('mql', { metaEvent: '<b>' })).statusCode).toBe(422);
    expect((await put('mql', { googleEvent: 'abc' })).statusCode).toBe(422);
    expect((await put('won', {})).statusCode).toBe(422);
    expect((await put('mql', {}, randomUUID())).statusCode).toBe(404);
    expect(await written(a.projectId)).toEqual(before);
  });
});

describe('GET /m/v1/projects/:projectId/conversion/mappings and /conversion-events', () => {
  it('staff page the log newest first, filtered by state', async () => {
    const { a } = phone.world;
    for (const role of ['superAdmin', 'manager'] as const) {
      const first = (
        await phone.as(role, 'GET', logPath(a.projectId, '?limit=2'))
      ).json() as ConversionEventsPage;
      expect(first.items.map((e) => e.id)).toEqual([events[2], events[1]]);
      expect(first.items[0]?.leadId).toBe(a.leadId);
      const next = `?limit=2&cursor=${first.nextCursor}`;
      const second = (
        await phone.as(role, 'GET', logPath(a.projectId, next))
      ).json() as ConversionEventsPage;
      expect(second.items.map((e) => e.id)).toEqual([events[0]]);
      expect(second.nextCursor).toBeNull();
      const failed = (
        await phone.as(role, 'GET', logPath(a.projectId, '?state=failed'))
      ).json() as ConversionEventsPage;
      expect(failed.items.map((e) => e.id)).toEqual([events[1]]);
    }
  });

  it("another client project's log never carries these events", async () => {
    const { b } = phone.world;
    const res = await phone.as('manager', 'GET', logPath(b.projectId));
    expect(res.statusCode).toBe(200);
    for (const id of events) expect(res.body).not.toContain(id);
  });

  it('a client user is refused on both (403 own, 404 another); an unknown project is 404', async () => {
    const { a } = phone.world;
    for (const path of [mappingsPath(a.projectId), logPath(a.projectId)]) {
      expect((await phone.as('client', 'GET', path)).statusCode).toBe(403);
      expect((await phone.as('otherClient', 'GET', path)).statusCode).toBe(404);
    }
    expect((await phone.as('manager', 'GET', mappingsPath(randomUUID()))).statusCode).toBe(404);
    expect((await phone.as('manager', 'GET', logPath(randomUUID()))).statusCode).toBe(404);
  });
});
