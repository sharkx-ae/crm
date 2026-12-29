import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { buildPhone } from '../../../tests/helpers/mobile.ts';

// M24 S8: edit and delete a lead on the phone, the twins of the web's PATCH and DELETE, as the four people of M13 S2.
// The rules of the service are tested with the web route (leads/edit-delete.test.ts); here: who may, what an older app
// sends, and what one change leaves behind.
let phone: Awaited<ReturnType<typeof buildPhone>>;
const db = rawClient();
const rows = async <T>(sql: string, params: unknown[]) => (await db.query(sql, params)).rows as T[];
const audits = (id: string) =>
  rows<{ action: string; actor_id: string; meta: Record<string, unknown> }>(
    "select action, actor_id, meta from audit_log where entity = 'lead' and entity_id = $1 order by at, id",
    [id],
  );
const stored = async (leadId: string) =>
  (
    await rows<Record<string, unknown>>(
      `select c.name, c.phone_e164 as phone, c.email, l.campaign, l.services, l.product,
              l.appointment_at as appointment
         from leads l join contacts c on c.id = l.contact_id where l.id = $1`,
      [leadId],
    )
  )[0];
const count = async (table: string, id: string) =>
  Number(
    (await rows<{ n: string }>(`select count(*) as n from ${table} where id = $1`, [id]))[0]?.n,
  );

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
});
afterAll(async () => {
  await db.end();
  await phone.close();
});

/** The user behind a token (buildPhone's manager is not the world's one). */
const idOf = async (role: 'superAdmin' | 'manager') =>
  (await phone.as(role, 'GET', '/me')).json().userId as string;
const url = (leadId: string) => `/leads/${leadId}`;
const del = (leadId: string, projectId: string) => `/leads/${leadId}?projectId=${projectId}`;
// A number of its own for each run: the database keeps what earlier test files wrote.
const digits = String(Math.floor(Math.random() * 9_000_000) + 1_000_000);
const seven = (projectId: string, more = '') => ({
  projectId,
  name: `Layla ${more}`,
  phone: `+97150${more === 'two' ? '8' : '7'}${digits.slice(1)}`,
  email: `layla-${more}-${digits}@example.com`,
  campaign: 'Spring',
  services: 'Whitening',
  product: 'Kit',
  appointment: '2026-03-01T09:30',
});

describe('PATCH /m/v1/leads/:id', () => {
  it('a client user is refused on its own client project (403), and finds nothing on another (404)', async () => {
    const { a } = phone.world;
    const before = await stored(a.leadId);
    const body = seven(a.projectId, 'no');
    expect((await phone.as('client', 'PATCH', url(a.leadId), body)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'PATCH', url(a.leadId), body)).statusCode).toBe(404);
    expect(await stored(a.leadId)).toEqual(before);
    expect(await audits(a.leadId)).toEqual([]);
  });

  it('a lead of another client project is 404 for staff too', async () => {
    const { a, b } = phone.world;
    for (const role of ['superAdmin', 'manager'] as const) {
      const res = await phone.as(role, 'PATCH', url(b.leadId), seven(a.projectId, 'no'));
      expect(res.statusCode, role).toBe(404);
    }
    expect(await audits(b.leadId)).toEqual([]);
  });

  it('a manager and the super admin change all seven fields: one audit row and one activity line each', async () => {
    const { a, b } = phone.world;
    for (const [role, p, more] of [
      ['manager', a, 'one'],
      ['superAdmin', b, 'two'],
    ] as const) {
      const who = await idOf(role);
      const body = seven(p.projectId, more);
      const res = await phone.as(role, 'PATCH', url(p.leadId), body);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({
        changed: true,
        lead: {
          id: p.leadId,
          name: body.name,
          phone: body.phone,
          email: body.email,
          campaign: 'Spring',
          services: 'Whitening',
          product: 'Kit',
        },
      });
      expect(res.json().lead.appointmentAt).not.toBeNull();
      expect(await stored(p.leadId)).toMatchObject({ name: body.name, phone: body.phone });
      const fields = ['name', 'phone', 'email', 'campaign', 'services', 'product', 'appointment'];
      expect(await audits(p.leadId)).toEqual([
        { action: 'lead.updated', actor_id: who, meta: { fields } },
      ]);
      const events = await rows<{ data: unknown }>(
        "select data from lead_events where lead_id = $1 and kind = 'edited'",
        [p.leadId],
      );
      expect(events).toEqual([{ data: { fields } }]);
    }
  });

  it('a number another contact holds is refused beside the phone, and nothing changes', async () => {
    const { a } = phone.world;
    const taken = `+97156${digits}`;
    await db.query('insert into contacts (id, project_id, phone_e164) values ($1, $2, $3)', [
      randomUUID(),
      a.projectId,
      taken,
    ]);
    const before = await stored(a.leadId);
    const res = await phone.as('manager', 'PATCH', url(a.leadId), {
      projectId: a.projectId,
      phone: taken,
      campaign: 'Not kept',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.details.issues).toEqual([{ path: 'phone', code: 'phone_taken' }]);
    expect(await stored(a.leadId)).toEqual(before);
  });

  it('an app from before M24 sends the name alone: the same answer, and the other fields stay', async () => {
    const { a } = phone.world;
    const before = await stored(a.leadId);
    const res = await phone.as('manager', 'PATCH', url(a.leadId), {
      projectId: a.projectId,
      name: '  Old App  ',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(Object.keys(res.json()).sort()).toEqual(['changed', 'lead']);
    expect(res.json()).toMatchObject({ changed: true, lead: { id: a.leadId, name: 'Old App' } });
    expect(await stored(a.leadId)).toEqual({ ...before, name: 'Old App' });
  });
});

describe('DELETE /m/v1/leads/:id', () => {
  it('a client user cannot, and a lead of another client project stays', async () => {
    const { a, b } = phone.world;
    const rowsBefore = (await audits(a.leadId)).length;
    expect((await phone.as('client', 'DELETE', del(a.leadId, a.projectId))).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'DELETE', del(a.leadId, a.projectId))).statusCode).toBe(
      404,
    );
    for (const role of ['superAdmin', 'manager'] as const) {
      const res = await phone.as(role, 'DELETE', del(b.leadId, a.projectId));
      expect(res.statusCode, role).toBe(404);
    }
    expect(await count('leads', a.leadId)).toBe(1);
    expect(await count('leads', b.leadId)).toBe(1);
    expect(await audits(a.leadId)).toHaveLength(rowsBefore);
  });

  it('a manager and the super admin delete: the lead goes, the contact and chat stay, one audit row', async () => {
    const { a, b } = phone.world;
    for (const [role, p] of [
      ['manager', a],
      ['superAdmin', b],
    ] as const) {
      const who = await idOf(role);
      const before = (await audits(p.leadId)).length;
      const res = await phone.as(role, 'DELETE', del(p.leadId, p.projectId));
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({ ok: true });
      expect(await count('leads', p.leadId)).toBe(0);
      expect(await count('contacts', p.contactId)).toBe(1);
      expect(await count('wa_conversations', p.conversationId)).toBe(1);
      const after = await audits(p.leadId);
      expect(after).toHaveLength(before + 1);
      expect(after.at(-1)).toMatchObject({ action: 'lead.deleted', actor_id: who });
      // A second time it is gone, and nothing more is written.
      expect((await phone.as(role, 'DELETE', del(p.leadId, p.projectId))).statusCode).toBe(404);
      expect(await audits(p.leadId)).toHaveLength(before + 1);
    }
  });
});
