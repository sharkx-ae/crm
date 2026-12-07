import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projects } from '../projects/schema.ts';

// GET/PATCH /projects/:projectId/automation (F12). Staff only. One audit row per save.

let app: FastifyInstance;
let managerToken: string;
let clientToken: string;
let ownId: string;
let otherId: string;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  ownId = randomUUID();
  otherId = randomUUID();
  await withSystem(ownId, async (tx) => {
    await tx.insert(projects).values({ id: ownId, name: `Auto ${ownId}` });
  });
  await withSystem(otherId, async (tx) => {
    await tx.insert(projects).values({ id: otherId, name: `Auto ${otherId}` });
  });
  const built = await buildTestApp();
  app = built.app;
  const manager = await seedUser({ role: 'manager' });
  managerToken = (await signIn(app, built.mail, manager.email)).token;
  const client = await seedUser({ role: 'client', projectId: ownId });
  clientToken = (await signIn(app, built.mail, client.email)).token;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const url = (id: string) => `/projects/${id}/automation`;
const get = (id: string, token = managerToken) =>
  app.inject({ method: 'GET', url: url(id), headers: asSession(token) });
const patch = (id: string, body: object, token = managerToken) =>
  app.inject({ method: 'PATCH', url: url(id), headers: asSession(token), payload: body });
const saved = async (id: string) =>
  (
    await db.query<{ meta: Record<string, unknown> }>(
      "select meta from audit_log where project_id = $1 and action = 'automation.settings_saved' order by at",
      [id],
    )
  ).rows;

describe('automation settings', () => {
  it('reads the column defaults, then saves the switch and the window', async () => {
    expect((await get(ownId)).json()).toEqual({ roundRobin: true, firstReplyMinutes: 15 });
    const res = await patch(ownId, { roundRobin: false, firstReplyMinutes: 30 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ roundRobin: false, firstReplyMinutes: 30 });
    expect((await get(ownId)).json()).toEqual({ roundRobin: false, firstReplyMinutes: 30 });
  });

  it('writes exactly one audit row, with the switch and the window only', async () => {
    const before = (await saved(otherId)).length;
    const res = await patch(otherId, { roundRobin: true, firstReplyMinutes: 45 });
    expect(res.statusCode, res.body).toBe(200);
    const rows = await saved(otherId);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)?.meta).toEqual({ roundRobin: true, firstReplyMinutes: 45 });
  });

  it('rejects a window outside 1 to 240 and writes no audit row', async () => {
    const before = (await saved(ownId)).length;
    for (const firstReplyMinutes of [0, 241, 15.5]) {
      const res = await patch(ownId, { roundRobin: true, firstReplyMinutes });
      expect(res.statusCode, String(firstReplyMinutes)).toBe(422);
    }
    expect(await saved(ownId)).toHaveLength(before);
  });

  it('an unknown project is 404 for staff', async () => {
    const missing = '22222222-2222-4222-8222-222222222222';
    expect((await get(missing)).statusCode).toBe(404);
    expect((await patch(missing, { roundRobin: true, firstReplyMinutes: 15 })).statusCode).toBe(
      404,
    );
  });

  it('a client user is refused on their own project and cannot see another', async () => {
    const before = (await saved(ownId)).length;
    expect((await get(ownId, clientToken)).statusCode).toBe(403);
    expect(
      (await patch(ownId, { roundRobin: false, firstReplyMinutes: 20 }, clientToken)).statusCode,
    ).toBe(403);
    expect((await get(otherId, clientToken)).statusCode).toBe(404);
    expect(
      (await patch(otherId, { roundRobin: false, firstReplyMinutes: 20 }, clientToken)).statusCode,
    ).toBe(404);
    expect(await saved(ownId)).toHaveLength(before);
  });

  it('asks can() for automation.manage; PATCH declares one audit row', () => {
    for (const key of [
      'GET /projects/:projectId/automation',
      'PATCH /projects/:projectId/automation',
    ]) {
      const spec = routeSpecs.get(key);
      if (!spec) throw new Error(`${key} not registered`);
      expect((spec.action as (i: unknown) => unknown)({ params: { projectId: ownId } })).toEqual({
        action: 'automation.manage',
        projectId: ownId,
      });
    }
    expect(routeSpecs.get('PATCH /projects/:projectId/automation')?.audit).toBe('one');
  });
});
