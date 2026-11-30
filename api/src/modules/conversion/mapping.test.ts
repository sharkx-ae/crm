import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { changeStatus } from '../leads/status.ts';
import { DEFAULT_MAPPINGS, ensureDefaultMappings } from './mapping.ts';

// F11b: the mapping table. Fake names and event names only.

const db = rawClient();
let app: FastifyInstance;
let manager: string;
let client: string;
let projectId: string;
let otherProject: string;

const newProject = async (): Promise<string> => {
  const id = randomUUID();
  await db.query('insert into projects (id, name) values ($1, $2)', [id, `F11b ${id}`]);
  return id;
};

beforeAll(async () => {
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  projectId = await newProject();
  otherProject = await newProject();
  manager = (await signIn(app, built.mail, (await seedUser({ role: 'manager' })).email)).token;
  client = (await signIn(app, built.mail, (await seedUser({ role: 'client', projectId })).email))
    .token;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const get = (p: string, token = manager) =>
  app.inject({
    method: 'GET',
    url: `/projects/${p}/conversion/mappings`,
    headers: asSession(token),
  });
const put = (p: string, status: string, payload: object, token = manager) =>
  app.inject({
    method: 'PUT',
    url: `/projects/${p}/conversion/mappings/${status}`,
    headers: asSession(token),
    payload,
  });
const rows = async (p: string) =>
  (
    await db.query(
      'select status, meta_event, google_event, enabled from conversion_mappings where project_id = $1',
      [p],
    )
  ).rows;

describe('defaults', () => {
  it('a client with no rows reads as four statuses, all off', async () => {
    const res = await get(projectId);
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toEqual(
      ['new', 'mql', 'sql', 'not_qualified'].map((status) => ({
        status,
        metaEvent: null,
        googleEvent: null,
        enabled: false,
      })),
    );
  });

  it('ensureDefaultMappings writes the mockup values and never overwrites a row that exists', async () => {
    const p = await newProject();
    await db.query(
      "insert into conversion_mappings (project_id, status, meta_event, enabled) values ($1,'mql','Custom',false)",
      [p],
    );
    await withSystem(p, (tx) => ensureDefaultMappings(tx, p));
    await withSystem(p, (tx) => ensureDefaultMappings(tx, p)); // idempotent
    const r = await rows(p);
    expect(r).toHaveLength(4);
    expect(r.find((x) => x.status === 'mql')).toMatchObject({
      meta_event: 'Custom',
      enabled: false,
    });
    expect(r.find((x) => x.status === 'sql')).toMatchObject({
      meta_event: 'Sales qualified',
      google_event: null,
      enabled: true,
    });
    expect(r.find((x) => x.status === 'not_qualified')?.enabled).toBe(false);
    expect(DEFAULT_MAPPINGS.map((m) => m.status)).toEqual(['new', 'mql', 'sql', 'not_qualified']);
  });

  it('the backfill migration adds the missing rows to an existing client and leaves edited ones alone', async () => {
    const p = await newProject();
    await db.query(
      "insert into conversion_mappings (project_id, status, meta_event, google_event, enabled) values ($1,'sql','Mine','999',false)",
      [p],
    );
    const sql = readFileSync(
      new URL('../../db/migrations/0013_f11b_default_conversion_mappings.sql', import.meta.url),
      'utf8',
    ).replace('ON CONFLICT', `WHERE p."id" = '${p}'\nON CONFLICT`); // this client only: other tests share the database
    await db.query(sql);
    await db.query(sql); // twice: still four rows
    const r = await rows(p);
    expect(r).toHaveLength(4);
    expect(r.find((x) => x.status === 'sql')).toMatchObject({
      meta_event: 'Mine',
      google_event: '999',
      enabled: false,
    });
    expect(r.find((x) => x.status === 'mql')).toMatchObject({
      meta_event: 'Marketing qualified',
      enabled: true,
    });
  });
});

describe('PUT /projects/:id/conversion/mappings/:status', () => {
  it('saves one status, shows it in the list and writes exactly one audit row without event names', async () => {
    const p = await newProject();
    const q =
      "select count(*)::int n, string_agg(meta::text, ' ') m from audit_log where action = 'conversion.mapping_saved' and project_id = $1";
    const before = await db.query(q, [p]);
    const res = await put(p, 'mql', {
      metaEvent: 'Qualified Lead',
      googleEvent: '111222333',
      enabled: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'mql',
      metaEvent: 'Qualified Lead',
      googleEvent: '111222333',
      enabled: true,
    });
    const after = await db.query(q, [p]);
    expect(after.rows[0].n - before.rows[0].n).toBe(1);
    expect(after.rows[0].m).toContain('"status": "mql"');
    expect(after.rows[0].m).not.toContain('Qualified Lead');
    expect(after.rows[0].m).not.toContain('111222333');
    const list = (await get(p)).json().items;
    expect(list.find((i: { status: string }) => i.status === 'mql')).toMatchObject({
      metaEvent: 'Qualified Lead',
      googleEvent: '111222333',
      enabled: true,
    });
    // a second save replaces, never duplicates
    await put(p, 'mql', { metaEvent: null, googleEvent: null, enabled: false });
    expect((await rows(p)).filter((x) => x.status === 'mql')).toEqual([
      { status: 'mql', meta_event: null, google_event: null, enabled: false },
    ]);
  });

  it.each([
    ['an event name with markup', { metaEvent: '<b>x</b>', googleEvent: null, enabled: true }],
    ['an empty event name', { metaEvent: '', googleEvent: null, enabled: true }],
    ['a 51-character event name', { metaEvent: 'a'.repeat(51), googleEvent: null, enabled: true }],
    [
      'a conversion action that is not an id',
      { metaEvent: null, googleEvent: 'lead_qualified', enabled: true },
    ],
    ['a missing switch', { metaEvent: null, googleEvent: null }],
  ])('rejects %s', async (_n, payload) => {
    expect((await put(projectId, 'mql', payload)).statusCode).toBe(422);
  });

  it('rejects an unknown status, answers 404 for an unknown client', async () => {
    const ok = { metaEvent: null, googleEvent: null, enabled: false };
    expect((await put(projectId, 'won', ok)).statusCode).toBe(422);
    expect((await put(randomUUID(), 'mql', ok)).statusCode).toBe(404);
    expect((await get(randomUUID())).statusCode).toBe(404);
  });

  it('a client user cannot read or write it, for its own client or another', async () => {
    const ok = { metaEvent: 'Lead', googleEvent: null, enabled: true };
    for (const p of [projectId, otherProject]) {
      expect([403, 404]).toContain((await get(p, client)).statusCode);
      expect([403, 404]).toContain((await put(p, 'mql', ok, client)).statusCode);
    }
    expect(await rows(otherProject)).toEqual([]);
  });
});

describe('what the mapping decides', () => {
  const by = { kind: 'user' as const, id: randomUUID() };
  const lead = async (p: string): Promise<string> => {
    const c = await db.query(
      "insert into contacts (project_id, name, phone_e164) values ($1,'Fake Mapping Person',$2) returning id",
      [p, `+97150${Math.floor(1000000 + Math.random() * 8999999)}`],
    );
    const l = await db.query(
      "insert into leads (project_id, contact_id, source, status, status_seq) values ($1,$2,'website','new',0) returning id",
      [p, c.rows[0].id],
    );
    return l.rows[0].id;
  };
  const platforms = async (leadId: string) =>
    (
      await db.query(
        'select platform from conversion_events where lead_id = $1 order by platform',
        [leadId],
      )
    ).rows.map((r) => r.platform);

  it('a status switched off creates no rows; one with a Meta event only creates one; with both, two', async () => {
    const p = await newProject();
    await withSystem(p, (tx) => ensureDefaultMappings(tx, p)); // mql: Meta only (Google starts empty)
    const a = await lead(p);
    await withSystem(p, (tx) => changeStatus(tx, a, 'mql', undefined, by));
    expect(await platforms(a)).toEqual(['meta']);

    await put(p, 'sql', { metaEvent: 'Sales qualified', googleEvent: '111222333', enabled: true });
    const b = await lead(p);
    await withSystem(p, (tx) => changeStatus(tx, b, 'sql', undefined, by));
    expect(await platforms(b)).toEqual(['meta', 'google']);

    await put(p, 'mql', { metaEvent: 'Marketing qualified', googleEvent: null, enabled: false });
    const c = await lead(p);
    await withSystem(p, (tx) => changeStatus(tx, c, 'mql', undefined, by));
    expect(await platforms(c)).toEqual([]);

    // not qualified is off by default
    const d = await lead(p);
    await withSystem(p, (tx) => changeStatus(tx, d, 'not_qualified', 'No budget', by));
    expect(await platforms(d)).toEqual([]);
  });
});
