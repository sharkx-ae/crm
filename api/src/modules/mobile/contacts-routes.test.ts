import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { buildPhone } from '../../../tests/helpers/mobile.ts';

// M15 S1: contacts on the phone, as the four people of M13 S2.
let phone: Awaited<ReturnType<typeof buildPhone>>;
const db = rawClient();
const count = async (table: string, col: string, id: string) =>
  Number((await db.query(`select count(*) as n from ${table} where ${col} = $1`, [id])).rows[0].n);

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
});
afterAll(async () => {
  await db.end();
  await phone.close();
});

const list = (projectId: string, more = '') => `/contacts?projectId=${projectId}${more}`;
const one = (id: string, projectId: string) => `/contacts/${id}?projectId=${projectId}`;

describe('GET /m/v1/contacts and /m/v1/contacts/:id', () => {
  it('the super admin and a manager list and open a contact', async () => {
    const { a } = phone.world;
    for (const role of ['superAdmin', 'manager'] as const) {
      const page = await phone.as(role, 'GET', list(a.projectId));
      expect(page.statusCode, page.body).toBe(200);
      expect(page.json()).toMatchObject({ total: 1, rows: [{ id: a.contactId }] });
      const profile = await phone.as(role, 'GET', one(a.contactId, a.projectId));
      expect(profile.statusCode, profile.body).toBe(200);
      expect(profile.json()).toMatchObject({
        contact: { id: a.contactId, name: 'Test Contact' },
        company: null,
        leads: [{ id: a.leadId, contactId: a.contactId }],
      });
    }
  });

  it('search and an unknown page size answer like the web', async () => {
    const { a } = phone.world;
    const none = await phone.as('manager', 'GET', list(a.projectId, '&q=nobody-by-this-name'));
    expect(none.json()).toEqual({ rows: [], total: 0 });
    expect((await phone.as('manager', 'GET', list(a.projectId, '&limit=7'))).statusCode).toBe(422);
  });

  it('a client user is refused on its own client project (403) and finds nothing on another (404)', async () => {
    const { a } = phone.world;
    for (const path of [list(a.projectId), one(a.contactId, a.projectId)]) {
      expect((await phone.as('client', 'GET', path)).statusCode, path).toBe(403);
      expect((await phone.as('otherClient', 'GET', path)).statusCode, path).toBe(404);
    }
  });

  it('a contact of another client project, or an unknown one, is 404 for staff', async () => {
    const { a, b } = phone.world;
    expect((await phone.as('manager', 'GET', one(b.contactId, a.projectId))).statusCode).toBe(404);
    expect((await phone.as('manager', 'GET', one(randomUUID(), a.projectId))).statusCode).toBe(404);
  });
});

describe('DELETE /m/v1/contacts/:id', () => {
  it('a client user cannot, and a contact of another client project stays', async () => {
    const { a, b } = phone.world;
    const path = one(a.contactId, a.projectId);
    expect((await phone.as('client', 'DELETE', path)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'DELETE', path)).statusCode).toBe(404);
    expect((await phone.as('manager', 'DELETE', one(b.contactId, a.projectId))).statusCode).toBe(
      404,
    );
    expect(await count('contacts', 'id', a.contactId)).toBe(1);
    expect(await count('contacts', 'id', b.contactId)).toBe(1);
    for (const id of [a.contactId, b.contactId])
      expect(await count('audit_log', 'entity_id', id)).toBe(0);
  });

  it('a manager and the super admin delete a person with their leads and chats, one audit row each', async () => {
    const { a, b } = phone.world;
    for (const [role, p] of [
      ['manager', a],
      ['superAdmin', b],
    ] as const) {
      const theirs = [
        ['notes', 'lead_id', p.leadId],
        ['tasks', 'lead_id', p.leadId],
        ['wa_messages', 'conversation_id', p.conversationId],
      ] as const;
      for (const [table, col, id] of theirs)
        expect(await count(table, col, id), table).toBeGreaterThan(0);
      const res = await phone.as(role, 'DELETE', one(p.contactId, p.projectId));
      expect(res.statusCode, res.body).toBe(200);
      expect(await count('contacts', 'id', p.contactId)).toBe(0);
      expect(await count('leads', 'contact_id', p.contactId)).toBe(0);
      expect(await count('wa_conversations', 'contact_id', p.contactId)).toBe(0);
      for (const [table, col, id] of theirs) expect(await count(table, col, id), table).toBe(0);
      expect(await count('audit_log', 'entity_id', p.contactId)).toBe(1);
      expect((await phone.as(role, 'DELETE', one(p.contactId, p.projectId))).statusCode).toBe(404);
    }
  });
});
