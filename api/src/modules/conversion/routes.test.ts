import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';

// F11a: the staff-only log and the dataset route. Fake names, numbers and tokens only.

const db = rawClient();
const KEY = `k1:${Buffer.alloc(32, 9).toString('base64')}`;
const TOKEN = 'EAAFAKE-dataset-token-route-0123456789';
let app: FastifyInstance;
let manager: string;
let client: string;
let projectId: string;
let otherProject: string;
const ids: string[] = [];

beforeAll(async () => {
  vi.stubEnv('TOKEN_ENC_KEY', KEY);
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  projectId = randomUUID();
  otherProject = randomUUID();
  for (const p of [projectId, otherProject]) {
    await db.query('insert into projects (id, name) values ($1, $2)', [p, `F11a routes ${p}`]);
  }
  manager = (await signIn(app, built.mail, (await seedUser({ role: 'manager' })).email)).token;
  client = (await signIn(app, built.mail, (await seedUser({ role: 'client', projectId })).email))
    .token;
  const contact = await db.query(
    "insert into contacts (project_id, name, phone_e164, email) values ($1,'Fake Person','+971500000052','fake.route@example.test') returning id",
    [projectId],
  );
  const lead = await db.query(
    "insert into leads (project_id, contact_id, source) values ($1,$2,'website') returning id",
    [projectId, contact.rows[0].id],
  );
  const states = ['sent', 'failed', 'skipped', 'pending', 'retrying'];
  for (const [i, state] of states.entries()) {
    const r = await db.query(
      "insert into conversion_events (project_id, lead_id, status, status_seq, platform, state, attempts, last_error, created_at) values ($1,$2,'mql',$3,'meta',$4,$5,$6,$7) returning id",
      [
        projectId,
        lead.rows[0].id,
        i + 1,
        state,
        i,
        state === 'failed' ? 'http_400_code_100' : state === 'skipped' ? 'no dataset' : null,
        new Date(Date.UTC(2026, 10, 1, 10, i)).toISOString(),
      ],
    );
    ids.push(r.rows[0].id);
  }
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const get = (url: string, token = manager) =>
  app.inject({ method: 'GET', url, headers: asSession(token) });

describe('GET /projects/:id/conversion-events', () => {
  it('lists newest first, with no phone, email or payload', async () => {
    const res = await get(`/projects/${projectId}/conversion-events`);
    expect(res.statusCode).toBe(200);
    const { items, nextCursor } = res.json();
    expect(nextCursor).toBeNull();
    expect(items.map((i: { state: string }) => i.state)).toEqual([
      'retrying',
      'pending',
      'skipped',
      'failed',
      'sent',
    ]);
    expect(items[3]).toMatchObject({
      leadName: 'Fake Person',
      error: 'http_400_code_100',
      platform: 'meta',
    });
    expect(res.body).not.toContain('971500000052');
    expect(res.body).not.toContain('fake.route@example.test');
  });

  it('filters by state and pages with a cursor', async () => {
    const failed = await get(`/projects/${projectId}/conversion-events?state=failed`);
    expect(failed.json().items).toHaveLength(1);
    const base = `/projects/${projectId}/conversion-events?limit=2`;
    const p1 = (await get(base)).json();
    expect(p1.items).toHaveLength(2);
    const p2 = (await get(`${base}&cursor=${p1.nextCursor}`)).json();
    const p3 = (await get(`${base}&cursor=${p2.nextCursor}`)).json();
    const seen = [...p1.items, ...p2.items, ...p3.items].map((i: { id: string }) => i.id);
    expect(seen).toEqual([...ids].reverse());
    expect(p3.nextCursor).toBeNull();
  });

  it('refuses a malformed cursor and an unknown project', async () => {
    expect((await get(`/projects/${projectId}/conversion-events?cursor=nope`)).statusCode).toBe(
      422,
    );
    expect((await get(`/projects/${randomUUID()}/conversion-events`)).statusCode).toBe(404);
  });

  it('does not exist for a client user', async () => {
    for (const p of [projectId, otherProject]) {
      const res = await get(`/projects/${p}/conversion-events`, client);
      expect([403, 404]).toContain(res.statusCode);
      expect(res.body).not.toContain('Fake Person');
    }
  });
});

describe('PUT /projects/:id/conversion/meta-dataset', () => {
  const put = (
    token: string,
    p = projectId,
    payload: object = { datasetId: '555000111222', accessToken: TOKEN },
  ) =>
    app.inject({
      method: 'PUT',
      url: `/projects/${p}/conversion/meta-dataset`,
      headers: asSession(token),
      payload,
    });

  it('seals the token, never returns it, and writes exactly one audit row', async () => {
    const q =
      "select count(*)::int n, string_agg(meta::text, ' ') m from audit_log where action = 'conversion.dataset_saved'";
    const before = await db.query(q);
    const res = await put(manager);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ configured: true, datasetId: '555000111222' });
    expect(res.body).not.toContain(TOKEN);
    const after = await db.query(q);
    expect(after.rows[0].n - before.rows[0].n).toBe(1);
    expect(after.rows[0].m).not.toContain(TOKEN);
    const stored = await db.query(
      'select account_ref, enc_value from integration_tokens where project_id = $1',
      [projectId],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].account_ref).toBe('555000111222');
    expect(stored.rows[0].enc_value).not.toContain(TOKEN);
  });

  it('replaces the dataset: one dataset per client', async () => {
    await put(manager, projectId, { datasetId: '555000333444', accessToken: `${TOKEN}-2` });
    const stored = await db.query(
      'select account_ref from integration_tokens where project_id = $1',
      [projectId],
    );
    expect(stored.rows.map((r) => r.account_ref)).toEqual(['555000333444']);
  });

  it('rejects a bad dataset id and a missing project; a client cannot call it', async () => {
    const bad = { datasetId: 'abc', accessToken: TOKEN };
    expect((await put(manager, projectId, bad)).statusCode).toBe(422);
    expect((await put(manager, randomUUID())).statusCode).toBe(404);
    expect([403, 404]).toContain((await put(client)).statusCode);
    expect([403, 404]).toContain((await put(client, otherProject)).statusCode);
  });
});
