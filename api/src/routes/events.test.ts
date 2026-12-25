import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../tests/helpers/http.ts';
import { getPool } from '../db/index.ts';
import { emitChange, withSystem } from '../lib/tenant/index.ts';
import { notifyTx } from '../modules/notifications/index.ts';
import { projects } from '../modules/projects/schema.ts';

const raw = rawClient();

beforeAll(() => raw.connect());
afterAll(async () => {
  await raw.end();
  await getPool().end();
});

describe('GET /events', () => {
  it('hides the other client, shows its own leads and tasks, and pages with a cursor', async () => {
    const { app, mail } = await buildTestApp();
    const projectA = randomUUID();
    const projectB = randomUUID();
    await withSystem(projectA, (tx) =>
      tx.insert(projects).values({ id: projectA, name: `Events A ${projectA.slice(0, 8)}` }),
    );
    await withSystem(projectB, (tx) =>
      tx.insert(projects).values({ id: projectB, name: `Events B ${projectB.slice(0, 8)}` }),
    );
    const client = await seedUser({ role: 'client', projectId: projectA });
    const manager = await seedUser({ role: 'manager' });
    const clientToken = (await signIn(app, mail, client.email)).token;
    const managerToken = (await signIn(app, mail, manager.email)).token;

    const anon = await app.inject({ method: 'GET', url: '/events' });
    expect(anon.statusCode).toBe(404);

    const start = await app.inject({
      method: 'GET',
      url: '/events',
      headers: asSession(clientToken),
    });
    expect(start.statusCode).toBe(200);
    const since = start.json().cursor as string;
    expect(start.json()).toMatchObject({ refresh: false, changes: [] });
    // A client cursor is the newest row that client can see. Staff see every row, so the staff
    // assertion needs the staff cursor taken before the inserts, or a full table hides the new rows
    // behind the 100-row page.
    const staffStart = await app.inject({
      method: 'GET',
      url: '/events',
      headers: asSession(managerToken),
    });
    const staffSince = staffStart.json().cursor as string;

    const leadA = randomUUID();
    const taskA = randomUUID();
    const leadB = randomUUID();
    const taskB = randomUUID();
    await withSystem(projectA, async (tx) => {
      await emitChange(tx, 'lead', projectA, leadA);
      await emitChange(tx, 'task', projectA, taskA);
    });
    await withSystem(projectB, async (tx) => {
      await emitChange(tx, 'lead', projectB, leadB);
      await emitChange(tx, 'task', projectB, taskB);
    });

    const page = await app.inject({
      method: 'GET',
      url: `/events?since=${since}`,
      headers: asSession(clientToken),
    });
    expect(page.statusCode).toBe(200);
    const body = page.json();
    expect(body.refresh).toBe(false);
    expect(body.changes).toEqual([
      { kind: 'lead', projectId: projectA, id: leadA },
      { kind: 'task', projectId: projectA, id: taskA },
    ]);
    expect(JSON.stringify(body)).not.toContain(leadB);
    expect(JSON.stringify(body)).not.toContain(taskB);
    expect(JSON.stringify(body)).not.toContain(projectB);

    const staff = await app.inject({
      method: 'GET',
      url: `/events?since=${staffSince}`,
      headers: asSession(managerToken),
    });
    expect(staff.json().changes.map((c: { id: string }) => c.id)).toEqual(
      expect.arrayContaining([leadA, taskA, leadB]),
    );

    const next = await app.inject({
      method: 'GET',
      url: `/events?since=${body.cursor}`,
      headers: asSession(clientToken),
    });
    expect(next.json()).toMatchObject({ refresh: false, changes: [] });
    await app.close();
  });

  it('a cursor older than a deleted gap asks for a full refresh', async () => {
    const { app, mail } = await buildTestApp();
    const projectId = randomUUID();
    await withSystem(projectId, async (tx) => {
      await tx.insert(projects).values({ id: projectId, name: `Gap ${projectId.slice(0, 8)}` });
    });
    const client = await seedUser({ role: 'client', projectId });
    const ids = await withSystem(projectId, async (tx) => {
      for (let i = 0; i < 3; i++) await emitChange(tx, 'lead', projectId, randomUUID());
      const rows = await tx.execute<{ id: string }>(
        sql`select id::text as id from change_feed where project_id = ${projectId} order by id`,
      );
      return rows.rows.map((r) => r.id);
    });
    expect(ids).toHaveLength(3);
    await raw.query('delete from change_feed where id = any($1::bigint[])', [[ids[0], ids[1]]]);
    const token = (await signIn(app, mail, client.email)).token;
    const res = await app.inject({
      method: 'GET',
      url: `/events?since=${ids[0]}`,
      headers: asSession(token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().refresh).toBe(true);
    expect(res.json().changes).toEqual([]);
    await app.close();
  });

  it('a client does not receive a task id dressed up as a notification', async () => {
    const { app, mail } = await buildTestApp();
    const projectId = randomUUID();
    await withSystem(projectId, async (tx) => {
      await tx.insert(projects).values({ id: projectId, name: `Bell ${projectId.slice(0, 8)}` });
    });
    const client = await seedUser({ role: 'client', projectId });
    const manager = await seedUser({ role: 'manager' });
    const token = (await signIn(app, mail, client.email)).token;
    const start = await app.inject({
      method: 'GET',
      url: '/events',
      headers: asSession(token),
    });
    const since = start.json().cursor as string;
    const taskId = randomUUID();
    const connectionId = randomUUID();
    await withSystem(projectId, async (tx) => {
      await notifyTx(tx, {
        projectId,
        userIds: [manager.id],
        kind: 'task_due',
        refId: taskId,
      });
      await notifyTx(tx, {
        projectId,
        userIds: [client.id],
        kind: 'connection_issue',
        refId: connectionId,
      });
    });
    const page = await app.inject({
      method: 'GET',
      url: `/events?since=${since}`,
      headers: asSession(token),
    });
    expect(page.statusCode).toBe(200);
    const ids = page.json().changes.map((c: { id: string }) => c.id);
    expect(ids).toContain(connectionId);
    expect(ids).not.toContain(taskId);
    await app.close();
  });
});
