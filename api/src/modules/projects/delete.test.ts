import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';

let app: FastifyInstance;
let superToken: string;
let managerToken: string;
let mail: Awaited<ReturnType<typeof buildTestApp>>['mail'];
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  mail = built.mail;
  superToken = (await signInSuperAdmin(app, mail)).token;
  managerToken = (await signIn(app, mail, (await seedUser({ role: 'manager' })).email)).token;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const del = (id: string, token: string, body: object = { projectId: id }) =>
  app.inject({
    method: 'DELETE',
    url: `/projects/${id}`,
    headers: asSession(token),
    payload: body,
  });
const count = async (sql: string, args: unknown[]) => Number((await db.query(sql, args)).rows[0].n);

/** A world plus what a delete must remove: a session for the client user and a webhook event. */
async function arrange(): Promise<{ w: World; clientToken: string }> {
  const w = await seedWorld();
  const row = (await db.query('select email from users where id = $1', [w.clientA])).rows[0];
  // seedWorld users have no password: give this one a session directly.
  const pw = await seedUser({ role: 'client', projectId: w.a.projectId });
  const clientToken = (await signIn(app, mail, pw.email)).token;
  expect(row.email).toBeTruthy();
  await db.query(
    "insert into webhook_events (provider, external_id, project_id, payload) values ('meta', $1, $2, '{}')",
    [randomUUID(), w.a.projectId],
  );
  return { w, clientToken };
}

describe('DELETE /projects/:id', () => {
  it('removes the client, its data, webhook events and client users; the audit log stays', async () => {
    const { w, clientToken } = await arrange();
    const p = w.a.projectId;
    const members = (
      await db.query('select user_id from project_members where project_id = $1', [p])
    ).rows.map((r) => r.user_id as string);
    expect(members.length).toBe(2);
    await db.query(
      "insert into audit_log (actor_id, actor_kind, action, project_id, entity, entity_id, meta) values ($1, 'user', 'project.updated', $2, 'project', $3, '{}')",
      [w.superAdmin, p, p],
    );
    const auditBefore = await count('select count(*)::int n from audit_log where project_id = $1', [
      p,
    ]);

    const res = await del(p, superToken);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    expect(await count('select count(*)::int n from projects where id = $1', [p])).toBe(0);
    expect(await count('select count(*)::int n from leads where project_id = $1', [p])).toBe(0);
    expect(await count('select count(*)::int n from contacts where project_id = $1', [p])).toBe(0);
    expect(
      await count('select count(*)::int n from integration_tokens where project_id = $1', [p]),
    ).toBe(0);
    expect(
      await count('select count(*)::int n from project_members where project_id = $1', [p]),
    ).toBe(0);
    expect(
      await count('select count(*)::int n from webhook_events where project_id = $1', [p]),
    ).toBe(0);
    expect(await count('select count(*)::int n from users where id = any($1)', [members])).toBe(0);
    expect(
      await count('select count(*)::int n from sessions where user_id = any($1)', [members]),
    ).toBe(0);
    // Their next request is signed out.
    const me = await app.inject({ method: 'GET', url: '/me', headers: asSession(clientToken) });
    expect(me.statusCode).toBe(401);

    const audit = (
      await db.query('select action, meta from audit_log where project_id = $1 order by at', [p])
    ).rows;
    expect(audit.length).toBe(auditBefore + 1);
    expect(audit.at(-1)).toMatchObject({ action: 'project.deleted' });
    expect(audit.at(-1).meta).toEqual({ name: expect.any(String) });
    // The other client is untouched.
    expect(await count('select count(*)::int n from projects where id = $1', [w.b.projectId])).toBe(
      1,
    );
  });

  it('someone who is also in another project keeps the account and the session (R17)', async () => {
    const { w, clientToken } = await arrange();
    const [{ id }] = (
      await db.query(
        'select m.user_id as id from project_members m join sessions s on s.user_id = m.user_id where m.project_id = $1',
        [w.a.projectId],
      )
    ).rows;
    await db.query('insert into project_members (project_id, user_id) values ($1, $2)', [
      w.b.projectId,
      id,
    ]);
    expect((await del(w.a.projectId, superToken)).statusCode).toBe(200);
    const me = await app.inject({ method: 'GET', url: '/me', headers: asSession(clientToken) });
    expect(me.json().projectIds).toEqual([w.b.projectId]);
    // The person who was only in the deleted project is gone.
    expect(await count('select count(*)::int n from users where id = $1', [w.clientA])).toBe(0);
  });

  it('a second delete is 404 and writes no second audit row', async () => {
    const { w } = await arrange();
    expect((await del(w.a.projectId, superToken)).statusCode).toBe(200);
    expect((await del(w.a.projectId, superToken)).statusCode).toBe(404);
    expect(
      await count(
        "select count(*)::int n from audit_log where project_id = $1 and action = 'project.deleted'",
        [w.a.projectId],
      ),
    ).toBe(1);
  });

  it('a manager gets 403 and nothing is deleted', async () => {
    const { w } = await arrange();
    expect((await del(w.a.projectId, managerToken)).statusCode).toBe(403);
    expect(await count('select count(*)::int n from projects where id = $1', [w.a.projectId])).toBe(
      1,
    );
  });

  it('a client user gets 403 for its own client and 404 for another', async () => {
    const { w, clientToken } = await arrange();
    expect((await del(w.a.projectId, clientToken)).statusCode).toBe(403);
    expect((await del(w.b.projectId, clientToken)).statusCode).toBe(404);
    expect(await count('select count(*)::int n from projects where id = $1', [w.a.projectId])).toBe(
      1,
    );
  });

  it('a body that names another client is 404', async () => {
    const { w } = await arrange();
    expect((await del(w.a.projectId, superToken, { projectId: w.b.projectId })).statusCode).toBe(
      404,
    );
    expect(await count('select count(*)::int n from projects where id = $1', [w.a.projectId])).toBe(
      1,
    );
  });

  it('a member who is not a client user aborts everything', async () => {
    const { w } = await arrange();
    await db.query("update users set role = 'manager' where id = $1", [w.clientA]);
    const res = await del(w.a.projectId, superToken);
    expect(res.statusCode).toBe(409);
    expect(await count('select count(*)::int n from projects where id = $1', [w.a.projectId])).toBe(
      1,
    );
    expect(
      await count('select count(*)::int n from leads where project_id = $1', [w.a.projectId]),
    ).toBe(1);
    expect(
      await count('select count(*)::int n from webhook_events where project_id = $1', [
        w.a.projectId,
      ]),
    ).toBe(1);
    expect(await count('select count(*)::int n from users where id = $1', [w.clientA])).toBe(1);
    expect(
      await count(
        "select count(*)::int n from audit_log where project_id = $1 and action = 'project.deleted'",
        [w.a.projectId],
      ),
    ).toBe(0);
  });
});
