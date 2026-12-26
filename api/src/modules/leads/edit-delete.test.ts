import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { ingestLead } from './ingest.ts';

// PATCH and DELETE /leads/:id (L7). Staff only; edit changes the contact's details and the lead's campaign; delete is
// final and leaves a tombstone so a source that reads the lead again does not bring it back.

const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let managerToken: string;
let managerId: string;
let superToken: string;
let clientToken: string;
const project: Record<string, string> = {};
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp();
  app = built.app;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  for (const c of CLIENTS) project[c.key] = rows.find((r) => r.name === c.name)?.id as string;
  const manager = await seedUser({ role: 'manager' });
  managerId = manager.id;
  managerToken = (await signIn(app, built.mail, manager.email)).token;
  superToken = (await signInSuperAdmin(app, built.mail)).token;
  const client = await seedUser({ role: 'client', projectId: project.lum });
  clientToken = (await signIn(app, built.mail, client.email)).token;
});
afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const rows = async <T>(sql: string, args: unknown[]) => (await db.query(sql, args)).rows as T[];
const phone = () => `+9715${Math.floor(1e7 + Math.random() * 9e7)}`;

async function newLead(
  key = 'lum',
  extra: { phone?: string | null; externalId?: string | null; source?: string } = {},
): Promise<{ id: string; contactId: string }> {
  const contact = await db.query<{ id: string }>(
    'insert into contacts (project_id, name, phone_e164, email) values ($1, $2, $3, $4) returning id',
    [
      project[key],
      'Edit Test',
      extra.phone === undefined ? phone() : extra.phone,
      'edit@example.com',
    ],
  );
  const contactId = contact.rows[0]?.id as string;
  const lead = await db.query<{ id: string }>(
    'insert into leads (project_id, contact_id, source, external_id, campaign) values ($1, $2, $3, $4, $5) returning id',
    [project[key], contactId, extra.source ?? 'website', extra.externalId ?? null, 'Old campaign'],
  );
  return { id: lead.rows[0]?.id as string, contactId };
}

const edit = (
  id: string,
  body: Record<string, unknown>,
  token = managerToken,
  projectId = project.lum,
) =>
  app.inject({
    method: 'PATCH',
    url: `/leads/${id}`,
    headers: asSession(token),
    payload: { projectId, ...body },
  });
const remove = (id: string, token = managerToken, projectId = project.lum) =>
  app.inject({
    method: 'DELETE',
    url: `/leads/${id}?projectId=${projectId}`,
    headers: asSession(token),
  });

const contactOf = async (id: string) =>
  (
    await rows<{ name: string | null; phone_e164: string | null; email: string | null }>(
      'select c.name, c.phone_e164, c.email from contacts c join leads l on l.contact_id = c.id where l.id = $1',
      [id],
    )
  )[0];
const events = (id: string) =>
  rows<{ actor_id: string; data: Record<string, unknown> }>(
    "select actor_id, data from lead_events where lead_id = $1 and kind = 'edited' order by at",
    [id],
  );
const audits = (id: string, action: string) =>
  rows<{ meta: Record<string, unknown> }>(
    'select meta from audit_log where entity_id = $1 and action = $2 order by at',
    [id, action],
  );

describe('editing a lead', () => {
  it('changes the contact and the campaign; event, audit and change feed follow', async () => {
    const { id, contactId } = await newLead();
    const res = await edit(id, {
      name: '  Omar Haddad ',
      phone: '050 412 7781',
      email: 'Omar@Example.com',
      campaign: 'Spring offer',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().lead).toMatchObject({
      id,
      name: 'Omar Haddad',
      phone: '+971504127781',
      email: 'omar@example.com',
      campaign: 'Spring offer',
    });
    expect(await contactOf(id)).toEqual({
      name: 'Omar Haddad',
      phone_e164: '+971504127781',
      email: 'omar@example.com',
    });
    const ev = await events(id);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({
      actor_id: managerId,
      data: { fields: ['name', 'phone', 'email', 'campaign'] },
    });
    const audit = await audits(id, 'lead.updated');
    expect(audit).toHaveLength(1);
    expect(audit[0]?.meta).toEqual({ fields: ['name', 'phone', 'email', 'campaign'] });
    expect(JSON.stringify(audit)).not.toContain('Omar');
    const feed = await rows<{ n: string }>(
      "select count(*) n from change_feed where ref_id = $1 and kind = 'lead'",
      [id],
    );
    expect(Number(feed[0]?.n)).toBe(1);
    expect(contactId).toBeTruthy();
  });

  it('null or an empty string clears name, email and campaign; a missing field stays', async () => {
    const { id } = await newLead();
    const res = await edit(id, { name: null, email: '', campaign: '   ' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().lead).toMatchObject({ name: null, email: null, campaign: null });
    expect((await contactOf(id))?.phone_e164).toMatch(/^\+9715/);
  });

  it('services, product and the appointment start empty, are saved on the lead only, and can be cleared (R18)', async () => {
    const { id, contactId } = await newLead();
    const other = await db.query<{ id: string }>(
      "insert into leads (project_id, contact_id, source) values ($1, $2, 'website') returning id",
      [project.lum, contactId],
    );
    const empty = { services: null, product: null, appointmentAt: null };
    const one = async (leadId: string, token = managerToken) =>
      (
        await app.inject({
          url: `/leads/${leadId}?projectId=${project.lum}`,
          headers: asSession(token),
        })
      ).json().lead;
    expect(await one(id)).toMatchObject(empty);

    // 09:30 on the client's own clock (Dubai, UTC+4).
    const body = { services: ' Botox, filler ', product: 'Gold', appointment: '2026-12-01T09:30' };
    const res = await edit(id, body);
    expect(res.statusCode, res.body).toBe(200);
    const saved = {
      services: 'Botox, filler',
      product: 'Gold',
      appointmentAt: '2026-12-01T05:30:00.000Z',
    };
    expect(res.json().lead).toMatchObject({ ...saved, name: 'Edit Test' });
    expect(await one(other.rows[0]?.id as string)).toMatchObject(empty);
    expect((await events(id))[0]?.data).toEqual({ fields: ['services', 'product', 'appointment'] });
    expect(JSON.stringify(await audits(id, 'lead.updated'))).not.toContain('Botox');
    expect((await edit(id, body)).json().changed).toBe(false);

    // A client user's row does not carry them.
    const seen = await one(id, clientToken);
    for (const key of Object.keys(empty)) expect(seen).not.toHaveProperty(key);

    const cleared = await edit(id, { services: '', product: null, appointment: null });
    expect(cleared.json().lead).toMatchObject(empty);
    for (const bad of ['2026-02-30T09:30', '2026-13-01T09:30', '2026-12-01']) {
      expect((await edit(id, { appointment: bad })).statusCode, bad).toBe(422);
    }
  });

  it('every lead of the contact shows the new name', async () => {
    const first = await newLead();
    const second = await db.query<{ id: string }>(
      "insert into leads (project_id, contact_id, source) values ($1, $2, 'website') returning id",
      [project.lum, first.contactId],
    );
    expect((await edit(first.id, { name: 'Shared Name' })).statusCode).toBe(200);
    expect((await contactOf(second.rows[0]?.id as string))?.name).toBe('Shared Name');
  });

  it('saving what is already stored writes one audit row marked noop and no event', async () => {
    const { id } = await newLead();
    const res = await edit(id, { campaign: 'Old campaign', name: 'Edit Test' });
    expect(res.statusCode, res.body).toBe(200);
    expect(await events(id)).toEqual([]);
    expect((await audits(id, 'lead.updated'))[0]?.meta).toEqual({ noop: true });
  });

  it('the super admin may edit too', async () => {
    const { id } = await newLead();
    expect((await edit(id, { name: 'By Admin' }, superToken)).statusCode).toBe(200);
  });
});

describe('what an edit refuses', () => {
  it('an invalid phone or email is 422 and nothing changes', async () => {
    const { id } = await newLead();
    const bad = await edit(id, { phone: '12ab', campaign: 'Nope' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.details.issues).toEqual([{ path: 'phone', code: 'phone_invalid' }]);
    const badMail = await edit(id, { email: 'not-an-email' });
    expect(badMail.statusCode).toBe(422);
    expect(badMail.json().error.details.issues).toEqual([{ path: 'email', code: 'email_invalid' }]);
    expect((await contactOf(id))?.email).toBe('edit@example.com');
    expect(await events(id)).toEqual([]);
    expect(await audits(id, 'lead.updated')).toEqual([]);
  });

  it('a phone another contact of this client holds is 409 phone_taken', async () => {
    const other = await newLead('lum', { phone: '+971501110001' });
    const { id } = await newLead();
    const res = await edit(id, { phone: '+971 50 111 0001' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.details.issues).toEqual([{ path: 'phone', code: 'phone_taken' }]);
    expect((await contactOf(other.id))?.phone_e164).toBe('+971501110001');
  });

  it('the same phone on its own contact is not a conflict', async () => {
    const { id } = await newLead('lum', { phone: '+971501110002' });
    expect((await edit(id, { phone: '+971501110002', name: 'Same' })).statusCode).toBe(200);
  });

  it('clearing the only way to reach the contact is 422 contact_needs_key; clearing one of two is fine', async () => {
    const { id } = await newLead('lum', { phone: '+971501110003' });
    expect((await edit(id, { email: null })).statusCode).toBe(200);
    const res = await edit(id, { phone: '' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details.issues).toEqual([{ path: 'phone', code: 'contact_needs_key' }]);
    expect((await contactOf(id))?.phone_e164).toBe('+971501110003');
    // a contact that already had neither may still have its name edited
    await db.query(
      'update contacts set phone_e164 = null, email = null where id = (select contact_id from leads where id = $1)',
      [id],
    );
    expect((await edit(id, { name: 'Name Only' })).statusCode).toBe(200);
  });

  it('the answer says whether anything changed', async () => {
    const { id } = await newLead();
    expect((await edit(id, { campaign: 'Another' })).json().changed).toBe(true);
    expect((await edit(id, { campaign: 'Another' })).json().changed).toBe(false);
  });

  it('a request with no field is 422', async () => {
    const { id } = await newLead();
    expect((await edit(id, {})).statusCode).toBe(422);
  });

  it('a client user gets 403 for its own client and 404 for another', async () => {
    const { id } = await newLead();
    expect((await edit(id, { name: 'Hacked' }, clientToken)).statusCode).toBe(403);
    const foreign = await newLead('prl');
    expect((await edit(foreign.id, { name: 'Hacked' }, clientToken, project.prl)).statusCode).toBe(
      404,
    );
    expect((await contactOf(id))?.name).toBe('Edit Test');
  });

  it('a test lead, an unknown id and a lead of another client are 404 for staff', async () => {
    const test = await rows<{ id: string }>(
      'select id from leads where project_id = $1 and is_test',
      [project.lum],
    );
    for (const id of [test[0]?.id ?? randomUUID(), randomUUID()]) {
      expect((await edit(id, { name: 'X' })).statusCode, id).toBe(404);
    }
    const foreign = await newLead('prl');
    expect((await edit(foreign.id, { name: 'X' })).statusCode).toBe(404);
  });
});

describe('deleting a lead', () => {
  it('removes the lead and what hangs on it, keeps the contact, writes one audit row', async () => {
    const { id, contactId } = await newLead();
    await db.query("insert into notes (project_id, lead_id, text) values ($1, $2, 'n')", [
      project.lum,
      id,
    ]);
    await db.query(
      "insert into lead_events (project_id, lead_id, kind, actor_kind) values ($1, $2, 'created', 'system')",
      [project.lum, id],
    );
    const res = await remove(id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    for (const table of ['leads', 'notes', 'lead_events']) {
      const col = table === 'leads' ? 'id' : 'lead_id';
      const n = await rows<{ n: string }>(`select count(*) n from ${table} where ${col} = $1`, [
        id,
      ]);
      expect(Number(n[0]?.n), table).toBe(0);
    }
    const kept = await rows<{ n: string }>('select count(*) n from contacts where id = $1', [
      contactId,
    ]);
    expect(Number(kept[0]?.n)).toBe(1);
    const audit = await audits(id, 'lead.deleted');
    expect(audit).toHaveLength(1);
    expect(audit[0]?.meta).toEqual({ source: 'website', status: 'new', hadOwner: false });
  });

  it('the contact keeps its other leads', async () => {
    const first = await newLead();
    const second = await db.query<{ id: string }>(
      "insert into leads (project_id, contact_id, source) values ($1, $2, 'website') returning id",
      [project.lum, first.contactId],
    );
    expect((await remove(first.id)).statusCode).toBe(200);
    const left = await rows<{ id: string }>('select id from leads where contact_id = $1', [
      first.contactId,
    ]);
    expect(left.map((l) => l.id)).toEqual([second.rows[0]?.id]);
  });

  it('a second delete is 404', async () => {
    const { id } = await newLead();
    expect((await remove(id)).statusCode).toBe(200);
    expect((await remove(id)).statusCode).toBe(404);
  });

  it('a client user gets 403 for its own client and 404 for another; the lead stays', async () => {
    const { id } = await newLead();
    expect((await remove(id, clientToken)).statusCode).toBe(403);
    const foreign = await newLead('prl');
    expect((await remove(foreign.id, clientToken, project.prl)).statusCode).toBe(404);
    const n = await rows<{ n: string }>('select count(*) n from leads where id = $1', [id]);
    expect(Number(n[0]?.n)).toBe(1);
  });

  it('a test lead and a lead of another client are 404 for staff', async () => {
    const test = await rows<{ id: string }>(
      'select id from leads where project_id = $1 and is_test',
      [project.lum],
    );
    if (test[0]) expect((await remove(test[0].id)).statusCode).toBe(404);
    const foreign = await newLead('prl');
    expect((await remove(foreign.id)).statusCode).toBe(404);
  });
});

describe('a deleted lead does not come back', () => {
  it('the same external id read again is a replay: nothing is created', async () => {
    const externalId = `del-${randomUUID()}`;
    const first = await ingestLead({
      projectId: project.lum as string,
      source: 'linkedin',
      externalId,
      name: 'Come Back',
      phone: phone(),
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    expect(first.created).toBe(true);
    expect((await remove(first.leadId)).statusCode).toBe(200);

    const again = await ingestLead({
      projectId: project.lum as string,
      source: 'linkedin',
      externalId,
      name: 'Come Back',
      phone: phone(),
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    expect(again).toMatchObject({ leadId: first.leadId, created: false, merged: false });
    const n = await rows<{ n: string }>(
      'select count(*) n from leads where project_id = $1 and external_id = $2',
      [project.lum, externalId],
    );
    expect(Number(n[0]?.n)).toBe(0);
  });

  it('an id merged into the lead is remembered too', async () => {
    const number = phone();
    const first = await ingestLead({
      projectId: project.lum as string,
      source: 'meta',
      externalId: `m1-${randomUUID()}`,
      phone: number,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    const mergedId = `m2-${randomUUID()}`;
    const merged = await ingestLead({
      projectId: project.lum as string,
      source: 'meta',
      externalId: mergedId,
      phone: number,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    expect(merged).toMatchObject({ leadId: first.leadId, merged: true });
    expect((await remove(first.leadId)).statusCode).toBe(200);
    const tombs = await rows<{ n: string }>(
      'select count(*) n from deleted_lead_keys where lead_id = $1',
      [first.leadId],
    );
    expect(Number(tombs[0]?.n)).toBe(2);
    const again = await ingestLead({
      projectId: project.lum as string,
      source: 'meta',
      externalId: mergedId,
      phone: number,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    expect(again).toMatchObject({ created: false, merged: false });
  });

  it('a lead with no external id leaves no tombstone and a new submission is a new lead', async () => {
    const number = phone();
    const first = await ingestLead({
      projectId: project.lum as string,
      source: 'website',
      phone: number,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    expect((await remove(first.leadId)).statusCode).toBe(200);
    const tombs = await rows<{ n: string }>(
      'select count(*) n from deleted_lead_keys where lead_id = $1',
      [first.leadId],
    );
    expect(Number(tombs[0]?.n)).toBe(0);
    const again = await ingestLead({
      projectId: project.lum as string,
      source: 'website',
      phone: number,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    expect(again.created).toBe(true);
  });
});
