import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { asSession, buildTestApp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';

// DELETE /contacts/:id: staff only, the person's leads and chats go with them, one audit row, a tombstone per lead key.

let app: FastifyInstance;
let w: World;
let managerToken: string;
let clientToken: string;

beforeAll(async () => {
  await db.connect();
  const built = await buildTestApp();
  app = built.app;
  w = await seedWorld();
  managerToken = (await signIn(app, built.mail, (await seedUser({ role: 'manager' })).email)).token;
  const client = await seedUser({ role: 'client', projectId: w.a.projectId });
  clientToken = (await signIn(app, built.mail, client.email)).token;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const del = (token: string, contactId: string, projectId: string) =>
  app.inject({
    method: 'DELETE',
    url: `/contacts/${contactId}?projectId=${projectId}`,
    headers: asSession(token),
  });
const db = rawClient();
const count = async (table: string, col: string, id: string) =>
  Number((await db.query(`select count(*) as n from ${table} where ${col} = $1`, [id])).rows[0].n);

describe('DELETE /contacts/:id', () => {
  it('a client user is refused (403) and the contact stays', async () => {
    expect((await del(clientToken, w.a.contactId, w.a.projectId)).statusCode).toBe(403);
    expect(await count('contacts', 'id', w.a.contactId)).toBe(1);
  });

  it("another client's contact under this project id is 404", async () => {
    expect((await del(managerToken, w.b.contactId, w.a.projectId)).statusCode).toBe(404);
    expect(await count('contacts', 'id', w.b.contactId)).toBe(1);
  });

  it('a manager deletes the contact: leads, chats and the contact go; one audit row', async () => {
    const res = await del(managerToken, w.a.contactId, w.a.projectId);
    expect(res.statusCode).toBe(200);
    expect(await count('contacts', 'id', w.a.contactId)).toBe(0);
    expect(await count('leads', 'contact_id', w.a.contactId)).toBe(0);
    expect(await count('wa_conversations', 'contact_id', w.a.contactId)).toBe(0);
    expect(await count('audit_log', 'entity_id', w.a.contactId)).toBe(1);
  });

  it('a second delete is 404', async () => {
    expect((await del(managerToken, w.a.contactId, w.a.projectId)).statusCode).toBe(404);
  });
});
