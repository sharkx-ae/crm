import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reportsBreakdown } from '../../src/contracts/reports.ts';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { routeSpecs } from '../../src/lib/http/route.ts';
import { emitChange, withSystem } from '../../src/lib/tenant/index.ts';
import { expectClientSafe } from '../helpers/client-safe.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
import { asSession, buildTestApp, internal, type Mail, seedUser, signIn } from '../helpers/http.ts';

// Release 1: a client user of project A, on every registered api route.
// A foreign project answers 404 with the same body as an unknown id, and the body never carries B's ids.
// A staff-only action on A's own project answers 403. The closing test fails if a route is added and not listed.

const NOT_FOUND = { error: { code: 'NOT_FOUND' } };
const FORBIDDEN = { error: { code: 'FORBIDDEN' } };
const UNKNOWN = '00000000-0000-4000-8000-000000000000';
const HOURS = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  open: day <= 5,
  from: '09:00',
  to: '18:00',
}));

let app: FastifyInstance;
let mail: Mail;
let w: World;
let token: string;
let formA: string;
let formB: string;
const touched = new Set<string>();
const db = rawClient();

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

beforeAll(async () => {
  ({ app, mail } = await buildTestApp());
  await db.connect();
  w = await seedWorld();
  const client = await seedUser({ role: 'client', projectId: w.a.projectId });
  token = (await signIn(app, mail, client.email)).token;
  const forms = await db.query<{ id: string; project_id: string }>(
    'select id, project_id from lead_forms where project_id = any($1)',
    [[w.a.projectId, w.b.projectId]],
  );
  formA = forms.rows.find((r) => r.project_id === w.a.projectId)?.id as string;
  formB = forms.rows.find((r) => r.project_id === w.b.projectId)?.id as string;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

function call(key: string, method: Method, url: string, payload?: object, session = token) {
  touched.add(key);
  return app.inject({
    method,
    url,
    headers: asSession(session),
    payload,
  });
}

/** 404, identical to an unknown id, and none of B's row ids. */
async function expectHidden(key: string, method: Method, url: string, payload?: object) {
  const res = await call(key, method, url, payload);
  expect(res.statusCode, key).toBe(404);
  expect(res.json(), key).toEqual(NOT_FOUND);
  expect(res.body, key).not.toContain(w.b.leadId);
  expect(res.body, key).not.toContain(w.b.contactId);
  return res;
}

async function expectForbidden(key: string, method: Method, url: string, payload?: object) {
  const res = await call(key, method, url, payload);
  expect(res.statusCode, key).toBe(403);
  expect(res.json(), key).toEqual(FORBIDDEN);
  expect(res.body, key).not.toContain(w.b.leadId);
  return res;
}

describe('client of A, every route', () => {
  it('GET /health is public and carries no tenant data', async () => {
    touched.add('GET /health');
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(w.a.projectId);
    expect(res.body).not.toContain(w.b.projectId);
    for (const state of Object.values(res.json().checks.integrations as Record<string, string>)) {
      expect(['connected', 'needs_attention', 'broken']).toContain(state);
    }
  });

  it('GET /events returns this client only, its tasks included (R16)', async () => {
    const start = await call('GET /events', 'GET', '/events');
    expect(start.statusCode).toBe(200);
    const since = start.json().cursor as string;
    const leadA = '11111111-1111-4111-8111-111111111111';
    const taskA = '22222222-2222-4222-8222-222222222222';
    const leadB = '33333333-3333-4333-8333-333333333333';
    const taskB = '44444444-4444-4444-8444-444444444444';
    await withSystem(w.a.projectId, async (tx) => {
      await emitChange(tx, 'lead', w.a.projectId, leadA);
      await emitChange(tx, 'task', w.a.projectId, taskA);
    });
    await withSystem(w.b.projectId, async (tx) => {
      await emitChange(tx, 'lead', w.b.projectId, leadB);
      await emitChange(tx, 'task', w.b.projectId, taskB);
    });
    const res = await call('GET /events', 'GET', `/events?since=${since}`);
    expect(res.statusCode).toBe(200);
    const ids = res.json().changes.map((c: { id: string }) => c.id);
    expect(ids).toContain(leadA);
    expect(ids).toContain(taskA);
    expect(ids).not.toContain(leadB);
    expect(ids).not.toContain(taskB);
    expect(res.body).not.toContain(w.b.projectId);
    for (const c of res.json().changes as { projectId: string }[]) {
      expect(c.projectId).toBe(w.a.projectId);
    }
  });

  it('GET /me and the project switcher are A only', async () => {
    const me = await call('GET /me', 'GET', '/me');
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ role: 'client', projectIds: [w.a.projectId] });

    const options = await call('GET /projects/options', 'GET', '/projects/options');
    expect(options.statusCode).toBe(200);
    expect(options.json().options.map((o: { id: string }) => o.id)).toEqual([w.a.projectId]);
  });

  it('GET /projects/:id is 200 for A and 404 for B, same body as an unknown id', async () => {
    expect((await call('GET /projects/:id', 'GET', `/projects/${w.a.projectId}`)).statusCode).toBe(
      200,
    );
    const foreign = await expectHidden('GET /projects/:id', 'GET', `/projects/${w.b.projectId}`);
    const unknown = await app.inject({
      method: 'GET',
      url: `/projects/${UNKNOWN}`,
      headers: asSession(token),
    });
    expect(foreign.json()).toEqual(unknown.json());
  });

  it('clients home and create are staff-only (403) and do not create', async () => {
    await expectForbidden('GET /projects', 'GET', '/projects');
    const before = await db.query('select count(*)::int n from projects');
    await expectForbidden('POST /projects', 'POST', '/projects', {
      name: `Sneaky ${w.a.projectId.slice(0, 8)}`,
      city: 'Dubai',
      industry: 'Dental',
      firstUser: { email: 'sneaky-r1@test.local' },
    });
    const after = await db.query('select count(*)::int n from projects');
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('settings: 403 on A, 404 on B, and B is unchanged', async () => {
    const before = await db.query('select timezone from projects where id = $1', [w.b.projectId]);
    await expectForbidden(
      'PATCH /projects/:id/settings',
      'PATCH',
      `/projects/${w.a.projectId}/settings`,
      {
        projectId: w.a.projectId,
        timezone: 'Africa/Casablanca',
        businessHours: HOURS,
      },
    );
    await expectHidden(
      'PATCH /projects/:id/settings',
      'PATCH',
      `/projects/${w.b.projectId}/settings`,
      {
        projectId: w.b.projectId,
        timezone: 'Africa/Casablanca',
        businessHours: HOURS,
      },
    );
    const after = await db.query('select timezone from projects where id = $1', [w.b.projectId]);
    expect(after.rows).toEqual(before.rows);
  });

  it('website, icon and delete (R5): 403 on A, 404 on B, and B is unchanged', async () => {
    await expectForbidden(
      'PATCH /projects/:id/website',
      'PATCH',
      `/projects/${w.a.projectId}/website`,
      { projectId: w.a.projectId, website: 'https://client.ae' },
    );
    await expectHidden(
      'PATCH /projects/:id/website',
      'PATCH',
      `/projects/${w.b.projectId}/website`,
      { projectId: w.b.projectId, website: 'https://client.ae' },
    );
    // A has no stored icon: 404 for its own client, and the same 404 for B's.
    await expectHidden('GET /projects/:id/favicon', 'GET', `/projects/${w.a.projectId}/favicon`);
    await expectHidden('GET /projects/:id/favicon', 'GET', `/projects/${w.b.projectId}/favicon`);
    await expectForbidden('DELETE /projects/:id', 'DELETE', `/projects/${w.a.projectId}`, {
      projectId: w.a.projectId,
    });
    await expectHidden('DELETE /projects/:id', 'DELETE', `/projects/${w.b.projectId}`, {
      projectId: w.b.projectId,
    });
    const rows = await db.query('select id, website from projects where id = any($1)', [
      [w.a.projectId, w.b.projectId],
    ]);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.every((r) => r.website === null)).toBe(true);
  });

  it('client type (R16): 403 on A, 404 on B, and B is unchanged', async () => {
    const route = 'PATCH /projects/:id/business-type';
    const body = (id: string) => ({ projectId: id, businessType: 'b2b' });
    await expectForbidden(
      route,
      'PATCH',
      `/projects/${w.a.projectId}/business-type`,
      body(w.a.projectId),
    );
    await expectHidden(
      route,
      'PATCH',
      `/projects/${w.b.projectId}/business-type`,
      body(w.b.projectId),
    );
    const rows = await db.query('select business_type from projects where id = any($1)', [
      [w.a.projectId, w.b.projectId],
    ]);
    expect(rows.rows.map((r) => r.business_type)).toEqual(['b2c', 'b2c']);
  });

  it('edit details: 403 on A, 404 on B, and B is unchanged', async () => {
    const body = (id: string) => ({ projectId: id, name: 'Renamed', city: 'Dubai', industry: 'x' });
    await expectForbidden(
      'PATCH /projects/:id/details',
      'PATCH',
      `/projects/${w.a.projectId}/details`,
      body(w.a.projectId),
    );
    await expectHidden(
      'PATCH /projects/:id/details',
      'PATCH',
      `/projects/${w.b.projectId}/details`,
      body(w.b.projectId),
    );
    const rows = await db.query("select count(*)::int n from projects where name = 'Renamed'");
    expect(rows.rows[0].n).toBe(0);
  });

  it('users: 403 on A, 404 on B, and a user id of B reveals nothing', async () => {
    await expectForbidden('GET /users', 'GET', `/users?kind=client&projectId=${w.a.projectId}`);
    await expectHidden('GET /users', 'GET', `/users?kind=client&projectId=${w.b.projectId}`);
    await expectForbidden('GET /users', 'GET', '/users?kind=manager');
    await expectForbidden('POST /users/invite', 'POST', '/users/invite', {
      kind: 'client',
      projectId: w.a.projectId,
      email: 'invite-a-r1@test.local',
      name: 'A',
    });
    await expectHidden('POST /users/invite', 'POST', '/users/invite', {
      kind: 'client',
      projectId: w.b.projectId,
      email: 'invite-b-r1@test.local',
      name: 'B',
    });
    await expectForbidden('POST /users/invite', 'POST', '/users/invite', {
      kind: 'manager',
      email: 'invite-m-r1@test.local',
      name: 'M',
    });
    // The route gate is clientuser.manage with no project id, so a client is 403 before the id is read.
    const status = await call('POST /users/:id/status', 'POST', `/users/${w.clientB}/status`, {
      status: 'disabled',
    });
    expect(status.statusCode).toBe(403);
    expect(status.json()).toEqual(FORBIDDEN);
    expect(status.body).not.toContain(w.b.projectId);
    const still = await db.query('select status from users where id = $1', [w.clientB]);
    expect(still.rows[0].status).toBe('active');
    // Resend an invite: the same staff gate, so a client is 403 before the id is read.
    await expectForbidden('POST /users/:id/invite', 'POST', `/users/${w.clientB}/invite`);
    // Delete one client user: 403 in A (even itself or a B id), 404 for B's project.
    const del = 'DELETE /projects/:projectId/client-users/:id';
    await expectForbidden(del, 'DELETE', `/projects/${w.a.projectId}/client-users/${w.clientB}`);
    await expectHidden(del, 'DELETE', `/projects/${w.b.projectId}/client-users/${w.clientB}`);
    // R5 delete a manager: user.manage (super admin only) with no project id, so a client is 403 before the id is read.
    await expectForbidden('DELETE /users/:id', 'DELETE', `/users/${w.clientB}`);
    const kept = await db.query('select id from users where id = $1', [w.clientB]);
    expect(kept.rows).toHaveLength(1);
  });

  it('R5: a client cannot delete a manager or a contact, and nothing is removed', async () => {
    // user.manage is super admin only and contact.delete is staff only: 403 before the id is read.
    await expectForbidden('DELETE /users/:id', 'DELETE', `/users/${w.clientB}`);
    await expectForbidden(
      'DELETE /contacts/:id',
      'DELETE',
      `/contacts/${w.a.contactId}?projectId=${w.a.projectId}`,
    );
    await expectHidden(
      'DELETE /contacts/:id',
      'DELETE',
      `/contacts/${w.b.contactId}?projectId=${w.b.projectId}`,
    );
    const user = await db.query('select 1 from users where id = $1', [w.clientB]);
    const contacts = await db.query('select 1 from contacts where id = any($1)', [
      [w.a.contactId, w.b.contactId],
    ]);
    expect(user.rowCount).toBe(1);
    expect(contacts.rowCount).toBe(2);
  });

  it('leads, export, assign and mark: A is client-safe, B is 404 either way the ids are combined', async () => {
    const list = await call('GET /leads', 'GET', `/leads?projectId=${w.a.projectId}`);
    expect(list.statusCode).toBe(200);
    expect(list.json().view).toBe('client');
    expectClientSafe(list.body, { leadWork: true });
    expect(list.body).not.toContain(w.b.leadId);
    await expectHidden('GET /leads', 'GET', `/leads?projectId=${w.b.projectId}`);

    const own = await call(
      'GET /leads/:id',
      'GET',
      `/leads/${w.a.leadId}?projectId=${w.a.projectId}`,
    );
    expect(own.statusCode).toBe(200);
    expect(own.json().view).toBe('client');
    expectClientSafe(own.body, { leadWork: true });
    await expectHidden('GET /leads/:id', 'GET', `/leads/${w.b.leadId}?projectId=${w.b.projectId}`);
    await expectHidden('GET /leads/:id', 'GET', `/leads/${w.b.leadId}?projectId=${w.a.projectId}`);

    await expectHidden('POST /leads/:id/status', 'POST', `/leads/${w.b.leadId}/status`, {
      projectId: w.b.projectId,
      to: 'mql',
    });
    await expectHidden('POST /leads/:id/status', 'POST', `/leads/${w.b.leadId}/status`, {
      projectId: w.a.projectId,
      to: 'mql',
    });
    const marked = await db.query('select status from leads where id = $1', [w.b.leadId]);
    expect(marked.rows[0].status).toBe('new');

    const exported = await call('POST /leads/export', 'POST', '/leads/export', {
      projectId: w.a.projectId,
      tab: 'all',
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.json().view).toBe('client');
    expectClientSafe(exported.body, { leadWork: true });
    for (const row of exported.json().rows as unknown[]) {
      expect(row).toHaveProperty('ownerName');
    }
    await expectHidden('POST /leads/export', 'POST', '/leads/export', {
      projectId: w.b.projectId,
      tab: 'all',
    });

    const assigned = await call('POST /leads/:id/assign', 'POST', `/leads/${w.a.leadId}/assign`, {
      projectId: w.a.projectId,
      ownerId: null,
    });
    expect(assigned.statusCode).toBe(200);
    // B's user is not a choice for A's lead.
    const foreignOwner = await call(
      'POST /leads/:id/assign',
      'POST',
      `/leads/${w.a.leadId}/assign`,
      { projectId: w.a.projectId, ownerId: w.clientB },
    );
    expect(foreignOwner.statusCode).toBe(422);
    await expectHidden('POST /leads/:id/assign', 'POST', `/leads/${w.b.leadId}/assign`, {
      projectId: w.b.projectId,
      ownerId: null,
    });

    await expectHidden('POST /leads/:id/assign', 'POST', `/leads/${w.b.leadId}/assign`, {
      projectId: w.a.projectId,
      ownerId: null,
    });

    // L7 edit and delete: staff only, so the client is 403 on its own lead and 404 on B's.
    await expectForbidden('PATCH /leads/:id', 'PATCH', `/leads/${w.a.leadId}`, {
      projectId: w.a.projectId,
      name: 'Nope',
    });
    await expectHidden('PATCH /leads/:id', 'PATCH', `/leads/${w.b.leadId}`, {
      projectId: w.b.projectId,
      name: 'Nope',
    });
    await expectForbidden(
      'DELETE /leads/:id',
      'DELETE',
      `/leads/${w.a.leadId}?projectId=${w.a.projectId}`,
    );
    await expectHidden(
      'DELETE /leads/:id',
      'DELETE',
      `/leads/${w.b.leadId}?projectId=${w.b.projectId}`,
    );

    // F3c T14 notes: client → 403; B's lead → 404.
    await expectForbidden(
      'GET /leads/:id/notes',
      'GET',
      `/leads/${w.a.leadId}/notes?projectId=${w.a.projectId}`,
    );
    await expectHidden(
      'GET /leads/:id/notes',
      'GET',
      `/leads/${w.b.leadId}/notes?projectId=${w.b.projectId}`,
    );
    await expectForbidden('POST /leads/:id/notes', 'POST', `/leads/${w.a.leadId}/notes`, {
      projectId: w.a.projectId,
      text: 'nope',
    });
    await expectHidden('POST /leads/:id/notes', 'POST', `/leads/${w.b.leadId}/notes`, {
      projectId: w.b.projectId,
      text: 'nope',
    });
  });

  it('form mapping and contacts: 404 for B, and B’s mapping is untouched', async () => {
    const before = await db.query('select mapping from lead_forms where id = $1', [formB]);
    await expectHidden('PUT /lead-forms/:id/mapping', 'PUT', `/lead-forms/${formB}/mapping`, {
      projectId: w.b.projectId,
      mapping: { Mobile: 'phone' },
    });
    await expectHidden('PUT /lead-forms/:id/mapping', 'PUT', `/lead-forms/${formB}/mapping`, {
      projectId: w.a.projectId,
      mapping: { Mobile: 'phone' },
    });
    const after = await db.query('select mapping from lead_forms where id = $1', [formB]);
    expect(after.rows).toEqual(before.rows);
    expect(formA).toBeTruthy();

    await expectForbidden('GET /contacts', 'GET', `/contacts?projectId=${w.a.projectId}`);
    await expectHidden('GET /contacts', 'GET', `/contacts?projectId=${w.b.projectId}`);
    await expectForbidden(
      'GET /contacts/:id',
      'GET',
      `/contacts/${w.a.contactId}?projectId=${w.a.projectId}`,
    );
    await expectHidden(
      'GET /contacts/:id',
      'GET',
      `/contacts/${w.b.contactId}?projectId=${w.b.projectId}`,
    );
    // Staff-only action on A's own project: 403 before the id is read, same body as an unknown id.
    const mixed = await call(
      'GET /contacts/:id',
      'GET',
      `/contacts/${w.b.contactId}?projectId=${w.a.projectId}`,
    );
    const randomId = await call(
      'GET /contacts/:id',
      'GET',
      `/contacts/${UNKNOWN}?projectId=${w.a.projectId}`,
    );
    expect(mixed.statusCode).toBe(403);
    expect(mixed.json()).toEqual(randomId.json());
    expect(mixed.body).not.toContain(w.b.contactId);

    // R5 delete a contact: staff only, so the client is 403 on its own contact and 404 on B's; both stay.
    await expectForbidden(
      'DELETE /contacts/:id',
      'DELETE',
      `/contacts/${w.a.contactId}?projectId=${w.a.projectId}`,
    );
    await expectHidden(
      'DELETE /contacts/:id',
      'DELETE',
      `/contacts/${w.b.contactId}?projectId=${w.b.projectId}`,
    );
    const contactsKept = await db.query('select id from contacts where id = any($1)', [
      [w.a.contactId, w.b.contactId],
    ]);
    expect(contactsKept.rows).toHaveLength(2);
  });

  it('overview is client-safe for A and 404 for B; audit is 403', async () => {
    const own = await call(
      'GET /reports/overview',
      'GET',
      `/reports/overview?projectId=${w.a.projectId}`,
    );
    expect(own.statusCode).toBe(200);
    expect(own.json().view).toBe('client');
    expectClientSafe(own.body);
    expect(own.body).not.toContain(w.b.leadId);
    await expectHidden(
      'GET /reports/overview',
      'GET',
      `/reports/overview?projectId=${w.b.projectId}`,
    );
    await expectForbidden('GET /audit', 'GET', '/audit');
  });

  it('breakdown is client-safe for A and 404 for B', async () => {
    const own = await call(
      'GET /reports/breakdown',
      'GET',
      `/reports/breakdown?projectId=${w.a.projectId}&range=30`,
    );
    expect(own.statusCode).toBe(200);
    const body = reportsBreakdown.parse(own.json());
    expect(body.range).toBe(30);
    expectClientSafe(own.body);
    expect(own.body).not.toContain('"view"');
    expect(own.body).not.toContain('"medianFirstReplyMin"');
    expect(own.body).not.toContain(w.b.leadId);
    expect(own.body).not.toContain(w.b.contactId);
    await expectHidden(
      'GET /reports/breakdown',
      'GET',
      `/reports/breakdown?projectId=${w.b.projectId}&range=7`,
    );
  });

  it("WhatsApp (F3a): A's own numbers and connect work for A, B's are hidden, the Meta webhook is closed here", async () => {
    const own = await call(
      'GET /projects/:projectId/whatsapp/numbers',
      'GET',
      `/projects/${w.a.projectId}/whatsapp/numbers`,
    );
    expect(own.statusCode).toBe(200);
    expect(own.body).not.toContain(w.b.projectId);
    const foreign = await expectHidden(
      'GET /projects/:projectId/whatsapp/numbers',
      'GET',
      `/projects/${w.b.projectId}/whatsapp/numbers`,
    );
    const unknown = await app.inject({
      method: 'GET',
      url: `/projects/${UNKNOWN}/whatsapp/numbers`,
      headers: asSession(token),
    });
    expect(foreign.json()).toEqual(unknown.json());

    const connect = {
      code: 'c',
      event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
      messagingAccountIds: ['1'],
      phoneNumberId: '2',
      isOnBizApp: true,
    };
    await expectHidden(
      'POST /projects/:projectId/whatsapp/connect',
      'POST',
      `/projects/${w.b.projectId}/whatsapp/connect`,
      connect,
    );
    // On A it is allowed for a client user; this test app has no Meta settings, so it stops at `not_configured`.
    const mine = await call(
      'POST /projects/:projectId/whatsapp/connect',
      'POST',
      `/projects/${w.a.projectId}/whatsapp/connect`,
      connect,
    );
    expect(mine.statusCode).toBe(502);
    expect(mine.json().error.details.reason).toBe('not_configured');
    expect(mine.body).not.toContain(w.b.projectId);

    // R7: deleting a number is staff only, so a client user gets 403 on its own project and 404 on another's.
    for (const [key, method, suffix] of [
      [
        'GET /projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
        'GET',
        '/delete-counts',
      ],
      ['DELETE /projects/:projectId/whatsapp/numbers/:numberId', 'DELETE', ''],
    ] as const) {
      const url = (p: string) => `/projects/${p}/whatsapp/numbers/${UNKNOWN}${suffix}`;
      await expectForbidden(key, method, url(w.a.projectId));
      await expectHidden(key, method, url(w.b.projectId));
    }

    // R7: a photo that is not there is the same 404 on A's project as on B's (and never a body).
    const photoKey = 'GET /projects/:projectId/whatsapp/messages/:messageId/media';
    for (const projectId of [w.a.projectId, w.b.projectId]) {
      await expectHidden(
        photoKey,
        'GET',
        `/projects/${projectId}/whatsapp/messages/${UNKNOWN}/media`,
      );
    }

    // The public Meta callback is 404 while Meta is not configured, whoever asks.
    touched.add('GET /webhooks/meta');
    touched.add('POST /webhooks/meta');
    const handshake = await app.inject({ method: 'GET', url: '/webhooks/meta?hub.mode=subscribe' });
    expect(handshake.statusCode).toBe(404);
    const delivery = await app.inject({
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(delivery.statusCode).toBe(404);
  });

  it("inbox: A's chats are readable, B's conversation is the same 404 as an unknown id", async () => {
    const { seedInboxChat } = await import('../helpers/inbox-seed.ts');
    const insertNumber = async (projectId: string) => {
      const id = (
        await db.query<{ id: string }>(
          `insert into wa_numbers (project_id, phone_e164, phone_number_id, waba_id, label)
           values ($1, $2, $3, $4, 'Inbox') returning id`,
          [
            projectId,
            `+9715${Math.floor(10000000 + Math.random() * 89999999)}`,
            `pn-${projectId}`,
            `waba-${projectId}`,
          ],
        )
      ).rows[0]?.id as string;
      return id;
    };
    const chatA = await seedInboxChat(db, w.a.projectId, await insertNumber(w.a.projectId), {
      name: 'A chat',
      messages: [
        { direction: 'in', origin: 'customer', type: 'text', text: 'hello', ts: new Date() },
      ],
    });
    const chatB = await seedInboxChat(db, w.b.projectId, await insertNumber(w.b.projectId), {
      name: 'B chat',
      messages: [
        { direction: 'in', origin: 'customer', type: 'text', text: 'hidden', ts: new Date() },
      ],
    });

    const summary = await call(
      'GET /projects/:projectId/inbox/summary',
      'GET',
      `/projects/${w.a.projectId}/inbox/summary`,
    );
    expect(summary.statusCode).toBe(200);
    expectClientSafe(summary.body);
    expect(summary.body).not.toContain(chatB.conversationId);
    expect(summary.body).not.toContain(chatB.phone);
    const foreignSummary = await expectHidden(
      'GET /projects/:projectId/inbox/summary',
      'GET',
      `/projects/${w.b.projectId}/inbox/summary`,
    );
    const unknownSummary = await app.inject({
      method: 'GET',
      url: `/projects/${UNKNOWN}/inbox/summary`,
      headers: asSession(token),
    });
    expect(foreignSummary.json()).toEqual(unknownSummary.json());

    const chats = await call(
      'GET /projects/:projectId/inbox/chats',
      'GET',
      `/projects/${w.a.projectId}/inbox/chats`,
    );
    expect(chats.statusCode).toBe(200);
    expect(chats.body).toContain(chatA.conversationId);
    expect(chats.body).not.toContain(chatB.conversationId);
    expect(chats.body).not.toContain(chatB.phone);
    expectClientSafe(chats.body);
    await expectHidden(
      'GET /projects/:projectId/inbox/chats',
      'GET',
      `/projects/${w.b.projectId}/inbox/chats`,
    );

    const thread = await call(
      'GET /projects/:projectId/inbox/chats/:conversationId/messages',
      'GET',
      `/projects/${w.a.projectId}/inbox/chats/${chatA.conversationId}/messages`,
    );
    expect(thread.statusCode).toBe(200);
    expectClientSafe(thread.body);
    const mixed = await expectHidden(
      'GET /projects/:projectId/inbox/chats/:conversationId/messages',
      'GET',
      `/projects/${w.a.projectId}/inbox/chats/${chatB.conversationId}/messages`,
    );
    const unknownThread = await app.inject({
      method: 'GET',
      url: `/projects/${w.a.projectId}/inbox/chats/${UNKNOWN}/messages`,
      headers: asSession(token),
    });
    expect(mixed.json()).toEqual(unknownThread.json());
    expect(mixed.body).not.toContain(chatB.phone);

    const read = await call(
      'POST /projects/:projectId/inbox/chats/:conversationId/read',
      'POST',
      `/projects/${w.a.projectId}/inbox/chats/${chatA.conversationId}/read`,
      { readUpTo: new Date().toISOString() },
    );
    expect(read.statusCode).toBe(200);
    await expectHidden(
      'POST /projects/:projectId/inbox/chats/:conversationId/read',
      'POST',
      `/projects/${w.a.projectId}/inbox/chats/${chatB.conversationId}/read`,
      { readUpTo: new Date().toISOString() },
    );

    // R9: a star is the caller's own flag on a chat they can see; a delete is staff only.
    const star = await call(
      'POST /projects/:projectId/inbox/chats/:conversationId/star',
      'POST',
      `/projects/${w.a.projectId}/inbox/chats/${chatA.conversationId}/star`,
      { starred: true },
    );
    expect(star.statusCode).toBe(200);
    await expectHidden(
      'POST /projects/:projectId/inbox/chats/:conversationId/star',
      'POST',
      `/projects/${w.a.projectId}/inbox/chats/${chatB.conversationId}/star`,
      { starred: true },
    );
    await expectForbidden(
      'DELETE /projects/:projectId/inbox/chats/:conversationId',
      'DELETE',
      `/projects/${w.a.projectId}/inbox/chats/${chatA.conversationId}`,
    );
    await expectHidden(
      'DELETE /projects/:projectId/inbox/chats/:conversationId',
      'DELETE',
      `/projects/${w.b.projectId}/inbox/chats/${chatB.conversationId}`,
    );

    // R8: a client user may send on their own project (the service tests cover it), never on another's: the same hidden 404
    // as an unknown id. Own-project cases use an unknown conversation so nothing is queued.
    const sendBody = { text: 'hello', clientRequestId: '66666666-6666-4666-8666-666666666666' };
    const sendKey = 'POST /projects/:projectId/whatsapp/conversations/:conversationId/messages';
    const retryKey = 'POST /projects/:projectId/whatsapp/messages/:messageId/retry';
    await expectHidden(
      sendKey,
      'POST',
      `/projects/${w.a.projectId}/whatsapp/conversations/${UNKNOWN}/messages`,
      sendBody,
    );
    await expectHidden(
      sendKey,
      'POST',
      `/projects/${w.b.projectId}/whatsapp/conversations/${chatB.conversationId}/messages`,
      sendBody,
    );
    await expectHidden(
      retryKey,
      'POST',
      `/projects/${w.a.projectId}/whatsapp/messages/${UNKNOWN}/retry`,
    );
    await expectHidden(
      retryKey,
      'POST',
      `/projects/${w.b.projectId}/whatsapp/messages/${UNKNOWN}/retry`,
    );

    // A chat becomes a lead only when a person marks it: another client's project, and an unknown chat, are the same hidden 404.
    const leadKey = 'POST /projects/:projectId/whatsapp/conversations/:conversationId/lead';
    await expectHidden(
      leadKey,
      'POST',
      `/projects/${w.a.projectId}/whatsapp/conversations/${UNKNOWN}/lead`,
    );
    await expectHidden(
      leadKey,
      'POST',
      `/projects/${w.b.projectId}/whatsapp/conversations/${chatB.conversationId}/lead`,
    );

    // R15: sending a file takes raw bytes. Another client's project is the same hidden 404 as an unknown chat, and nothing
    // is stored either way.
    const mediaKey = 'POST /projects/:projectId/whatsapp/conversations/:conversationId/media';
    touched.add(mediaKey);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(32, 1)]);
    const sendFile = (projectId: string, conversationId: string) =>
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/whatsapp/conversations/${conversationId}/media?clientRequestId=77777777-7777-4777-8777-777777777777&fileName=a.pdf`,
        headers: { ...asSession(token), 'content-type': 'application/octet-stream' },
        payload: pdf,
      });
    for (const res of [
      await sendFile(w.a.projectId, UNKNOWN),
      await sendFile(w.b.projectId, chatB.conversationId),
    ]) {
      expect(res.statusCode, mediaKey).toBe(404);
      expect(res.json(), mediaKey).toEqual(NOT_FOUND);
    }
  });

  it('POST /forms/:key is outside the client matrix', async () => {
    // The browser posts to web, which always answers 204. On the api the route is `anon`:
    // it takes a form key, not a session or a project id, so a client of A is not a caller
    // the matrix can describe. Without the internal token it is the same 404 as a missing route.
    touched.add('POST /forms/:key');
    const closed = await app.inject({
      method: 'POST',
      url: '/forms/not-a-client-key',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(closed.statusCode).toBe(404);
    expect(closed.json()).toEqual(NOT_FOUND);
    expect(closed.body).not.toContain(w.b.projectId);
    expect(closed.body).not.toContain(w.b.leadId);

    const res = await app.inject({
      method: 'POST',
      url: '/forms/not-a-client-key',
      headers: { ...internal(), 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(res.body).not.toContain(w.a.projectId);
    expect(res.body).not.toContain(w.b.projectId);
    expect(res.body).not.toContain(w.b.leadId);
    expect(res.body).not.toContain(w.b.contactId);
  });

  it('csv, hub and wizard: B matches an unknown project, and the agency list is staff-only', async () => {
    const csv = 'name,phone\nAda,971500000000';
    const stage = async (projectId: string) =>
      app.inject({
        method: 'POST',
        url: `/projects/${projectId}/csv-imports`,
        headers: { ...asSession(token), 'content-type': 'text/csv' },
        payload: csv,
      });
    touched.add('POST /projects/:projectId/csv-imports');
    const staged = await stage(w.b.projectId);
    const stagedUnknown = await stage(UNKNOWN);
    expect(staged.statusCode).toBe(404);
    expect(staged.json()).toEqual(NOT_FOUND);
    expect(staged.json()).toEqual(stagedUnknown.json());
    expect(staged.body).not.toContain(w.b.leadId);
    expect(staged.body).not.toContain(w.b.contactId);
    expect(staged.body).not.toContain(w.b.projectId);

    const mapping = { name: 'name' };
    await expectHidden(
      'POST /projects/:projectId/csv-imports/:uploadId/start',
      'POST',
      `/projects/${w.b.projectId}/csv-imports/${UNKNOWN}/start`,
      { projectId: w.b.projectId, mapping },
    );
    const startUnknown = await app.inject({
      method: 'POST',
      url: `/projects/${UNKNOWN}/csv-imports/${UNKNOWN}/start`,
      headers: asSession(token),
      payload: { projectId: UNKNOWN, mapping },
    });
    expect(startUnknown.statusCode).toBe(404);
    expect(startUnknown.json()).toEqual(NOT_FOUND);

    await expectHidden(
      'GET /projects/:projectId/csv-imports/:uploadId',
      'GET',
      `/projects/${w.b.projectId}/csv-imports/${UNKNOWN}`,
    );
    const readUnknown = await app.inject({
      method: 'GET',
      url: `/projects/${UNKNOWN}/csv-imports/${UNKNOWN}`,
      headers: asSession(token),
    });
    expect(readUnknown.json()).toEqual(NOT_FOUND);

    const hub = await call(
      'GET /projects/:projectId/integrations',
      'GET',
      `/projects/${w.a.projectId}/integrations`,
    );
    expect(hub.statusCode).toBe(200);
    expect(hub.body).not.toContain(w.b.projectId);
    const hubForeign = await expectHidden(
      'GET /projects/:projectId/integrations',
      'GET',
      `/projects/${w.b.projectId}/integrations`,
    );
    const hubUnknown = await app.inject({
      method: 'GET',
      url: `/projects/${UNKNOWN}/integrations`,
      headers: asSession(token),
    });
    expect(hubForeign.json()).toEqual(hubUnknown.json());

    // agency.read has no project id, so a client is 403 before any project is read.
    await expectForbidden('GET /connections', 'GET', '/connections?attention=needs');

    const connect = { projectId: w.b.projectId };
    await expectHidden(
      'POST /projects/:projectId/integrations/:platform/connect',
      'POST',
      `/projects/${w.b.projectId}/integrations/website/connect`,
      connect,
    );
    const connectUnknown = await app.inject({
      method: 'POST',
      url: `/projects/${UNKNOWN}/integrations/website/connect`,
      headers: asSession(token),
      payload: { projectId: UNKNOWN },
    });
    expect(connectUnknown.json()).toEqual(NOT_FOUND);

    await expectHidden(
      'GET /projects/:projectId/integrations/:platform/choices',
      'GET',
      `/projects/${w.b.projectId}/integrations/website/choices`,
    );
    const choicesUnknown = await app.inject({
      method: 'GET',
      url: `/projects/${UNKNOWN}/integrations/website/choices`,
      headers: asSession(token),
    });
    expect(choicesUnknown.json()).toEqual(NOT_FOUND);

    await expectHidden(
      'PUT /projects/:projectId/integrations/:platform/choices',
      'PUT',
      `/projects/${w.b.projectId}/integrations/website/choices`,
      { projectId: w.b.projectId, ids: [] },
    );
    const saveUnknown = await app.inject({
      method: 'PUT',
      url: `/projects/${UNKNOWN}/integrations/website/choices`,
      headers: asSession(token),
      payload: { projectId: UNKNOWN, ids: [] },
    });
    expect(saveUnknown.json()).toEqual(NOT_FOUND);

    // L6: a client cannot take another client's connection apart, and an unknown project looks the same.
    await expectHidden(
      'POST /projects/:projectId/integrations/:platform/disconnect',
      'POST',
      `/projects/${w.b.projectId}/integrations/meta/disconnect`,
      { projectId: w.b.projectId },
    );
    const disconnectUnknown = await app.inject({
      method: 'POST',
      url: `/projects/${UNKNOWN}/integrations/meta/disconnect`,
      headers: asSession(token),
      payload: { projectId: UNKNOWN },
    });
    expect(disconnectUnknown.json()).toEqual(NOT_FOUND);

    // F5/F6: the connected forms and the Google webhook link belong to one client; another client's are hidden.
    await expectHidden(
      'GET /projects/:projectId/integrations/:platform/forms',
      'GET',
      `/projects/${w.b.projectId}/integrations/meta/forms`,
    );
    await expectHidden(
      'GET /projects/:projectId/integrations/google/webhook',
      'GET',
      `/projects/${w.b.projectId}/integrations/google/webhook`,
    );

    // The OAuth completion needs a session and a state this server signed for that person; the Google webhook trusts only its key.
    touched.add('POST /oauth/:platform/complete');
    const forged = await app.inject({
      method: 'POST',
      url: '/oauth/meta/complete',
      payload: { code: 'x', state: 'forged' },
    });
    expect(forged.statusCode).toBeGreaterThanOrEqual(400); // needs the internal token and a session
    touched.add('POST /webhooks/google');
    const google = await app.inject({
      method: 'POST',
      url: '/webhooks/google',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(google.statusCode).toBe(404); // Google is not configured on this app
    touched.add('POST /webhooks/tiktok'); // F9a: trusts only its signature, and is 404 while TikTok is not configured
    const tiktok = await app.inject({
      method: 'POST',
      url: '/webhooks/tiktok',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(tiktok.statusCode).toBe(404); // TikTok is not configured on this app
    touched.add('POST /webhooks/snapchat'); // F9b: trusts only its signature, and is 404 while Snapchat is not configured
    const snapchat = await app.inject({
      method: 'POST',
      url: '/webhooks/snapchat',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(snapchat.statusCode).toBe(404); // Snapchat is not configured on this app

    await expectHidden(
      'PUT /projects/:projectId/forms/origins',
      'PUT',
      `/projects/${w.b.projectId}/forms/origins`,
      { projectId: w.b.projectId, origins: ['https://client.example'] },
    );
    const originsUnknown = await app.inject({
      method: 'PUT',
      url: `/projects/${UNKNOWN}/forms/origins`,
      headers: asSession(token),
      payload: { projectId: UNKNOWN, origins: ['https://client.example'] },
    });
    expect(originsUnknown.json()).toEqual(NOT_FOUND);

    await expectHidden(
      'POST /projects/:projectId/forms/rotate',
      'POST',
      `/projects/${w.b.projectId}/forms/rotate`,
      { projectId: w.b.projectId },
    );
    const rotateUnknown = await app.inject({
      method: 'POST',
      url: `/projects/${UNKNOWN}/forms/rotate`,
      headers: asSession(token),
      payload: { projectId: UNKNOWN },
    });
    expect(rotateUnknown.json()).toEqual(NOT_FOUND);
  });

  it('notifications: A is the caller’s own rows, B matches an unknown project', async () => {
    const own = await call(
      'GET /notifications',
      'GET',
      `/notifications?projectId=${w.a.projectId}`,
    );
    expect(own.statusCode).toBe(200);
    expect(own.body).not.toContain(w.b.projectId);
    expect(own.body).not.toContain(w.b.leadId);
    const foreign = await expectHidden(
      'GET /notifications',
      'GET',
      `/notifications?projectId=${w.b.projectId}`,
    );
    const unknown = await app.inject({
      method: 'GET',
      url: `/notifications?projectId=${UNKNOWN}`,
      headers: asSession(token),
    });
    expect(foreign.json()).toEqual(unknown.json());

    await expectHidden('POST /notifications/read', 'POST', '/notifications/read', {
      projectId: w.b.projectId,
    });
    const readUnknown = await app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: asSession(token),
      payload: { projectId: UNKNOWN },
    });
    expect(readUnknown.statusCode).toBe(404);
    expect(readUnknown.json()).toEqual(NOT_FOUND);
  });

  it('stages, board and lead move are staff-only on A and hidden on B', async () => {
    await expectForbidden(
      'GET /projects/:projectId/stages',
      'GET',
      `/projects/${w.a.projectId}/stages`,
    );
    await expectForbidden(
      'POST /projects/:projectId/stages',
      'POST',
      `/projects/${w.a.projectId}/stages`,
      {
        projectId: w.a.projectId,
        name: 'Sneaky',
      },
    );
    await expectForbidden(
      'PUT /projects/:projectId/stages/order',
      'PUT',
      `/projects/${w.a.projectId}/stages/order`,
      { projectId: w.a.projectId, ids: [UNKNOWN] },
    );
    await expectForbidden(
      'PATCH /projects/:projectId/stages/:id',
      'PATCH',
      `/projects/${w.a.projectId}/stages/${UNKNOWN}`,
      { projectId: w.a.projectId, name: 'Sneaky' },
    );
    await expectForbidden(
      'DELETE /projects/:projectId/stages/:id',
      'DELETE',
      `/projects/${w.a.projectId}/stages/${UNKNOWN}`,
      { projectId: w.a.projectId },
    );
    await expectForbidden(
      'POST /projects/:projectId/leads/:leadId/stage',
      'POST',
      `/projects/${w.a.projectId}/leads/${w.a.leadId}/stage`,
      { projectId: w.a.projectId, stageId: UNKNOWN },
    );
    await expectForbidden(
      'GET /projects/:projectId/pipeline',
      'GET',
      `/projects/${w.a.projectId}/pipeline`,
    );

    const hidden: [string, Method, string, object?][] = [
      ['GET /projects/:projectId/stages', 'GET', `/projects/${w.b.projectId}/stages`],
      [
        'POST /projects/:projectId/stages',
        'POST',
        `/projects/${w.b.projectId}/stages`,
        { projectId: w.b.projectId, name: 'Sneaky' },
      ],
      [
        'PUT /projects/:projectId/stages/order',
        'PUT',
        `/projects/${w.b.projectId}/stages/order`,
        { projectId: w.b.projectId, ids: [UNKNOWN] },
      ],
      [
        'PATCH /projects/:projectId/stages/:id',
        'PATCH',
        `/projects/${w.b.projectId}/stages/${UNKNOWN}`,
        { projectId: w.b.projectId, name: 'Sneaky' },
      ],
      [
        'DELETE /projects/:projectId/stages/:id',
        'DELETE',
        `/projects/${w.b.projectId}/stages/${UNKNOWN}`,
        { projectId: w.b.projectId },
      ],
      [
        'POST /projects/:projectId/leads/:leadId/stage',
        'POST',
        `/projects/${w.b.projectId}/leads/${w.b.leadId}/stage`,
        { projectId: w.b.projectId, stageId: UNKNOWN },
      ],
      ['GET /projects/:projectId/pipeline', 'GET', `/projects/${w.b.projectId}/pipeline`],
    ];
    for (const [key, method, url, payload] of hidden) {
      const foreign = await expectHidden(key, method, url, payload);
      const unknownUrl = url.replaceAll(w.b.projectId, UNKNOWN).replaceAll(w.b.leadId, UNKNOWN);
      const unknownPayload = payload
        ? JSON.parse(JSON.stringify(payload).replaceAll(w.b.projectId, UNKNOWN))
        : undefined;
      const unknown = await app.inject({
        method,
        url: unknownUrl,
        headers: asSession(token),
        payload: unknownPayload,
      });
      expect(unknown.statusCode, key).toBe(404);
      expect(foreign.json(), key).toEqual(unknown.json());
    }
  });

  it('qualification settings are staff-only: 403 on A, hidden on B', async () => {
    const body = (id: string) => ({
      projectId: id,
      mqlDefinition: 'Sneaky',
      sqlDefinition: 'Sneaky',
      reasons: ['Sneaky'],
    });
    const routes = (id: string): [string, Method, string, object?][] => [
      ['GET /projects/:projectId/qualification', 'GET', `/projects/${id}/qualification`],
      ['PUT /projects/:projectId/qualification', 'PUT', `/projects/${id}/qualification`, body(id)],
    ];
    for (const [key, method, url, payload] of routes(w.a.projectId)) {
      await expectForbidden(key, method, url, payload);
    }
    for (const [key, method, url, payload] of routes(w.b.projectId)) {
      const foreign = await expectHidden(key, method, url, payload);
      const unknownPayload = payload
        ? JSON.parse(JSON.stringify(payload).replaceAll(w.b.projectId, UNKNOWN))
        : undefined;
      const unknown = await app.inject({
        method,
        url: url.replaceAll(w.b.projectId, UNKNOWN),
        headers: asSession(token),
        payload: unknownPayload,
      });
      expect(unknown.statusCode, key).toBe(404);
      expect(foreign.json(), key).toEqual(unknown.json());
    }
  });

  it('conversion feedback is staff-only: 403 on A, hidden on B', async () => {
    const body = { datasetId: '555000111222', accessToken: 'EAAFAKE-sneaky-token-0123456789' };
    const routes = (id: string): [string, Method, string, object?][] => [
      ['GET /projects/:projectId/conversion-events', 'GET', `/projects/${id}/conversion-events`],
      [
        'PUT /projects/:projectId/conversion/meta-dataset',
        'PUT',
        `/projects/${id}/conversion/meta-dataset`,
        body,
      ],
      [
        'GET /projects/:projectId/conversion/mappings',
        'GET',
        `/projects/${id}/conversion/mappings`,
      ],
      [
        'PUT /projects/:projectId/conversion/mappings/:status',
        'PUT',
        `/projects/${id}/conversion/mappings/mql`,
        { metaEvent: 'Sneaky', googleEvent: null, enabled: true },
      ],
    ];
    for (const [key, method, url, payload] of routes(w.a.projectId)) {
      await expectForbidden(key, method, url, payload);
    }
    for (const [key, method, url, payload] of routes(w.b.projectId)) {
      const foreign = await expectHidden(key, method, url, payload);
      const unknown = await app.inject({
        method,
        url: url.replaceAll(w.b.projectId, UNKNOWN),
        headers: asSession(token),
        payload,
      });
      expect(unknown.statusCode, key).toBe(404);
      expect(foreign.json(), key).toEqual(unknown.json());
    }
  });

  it("tasks: open on A (R16), hidden on B, and nothing of B through A's path", async () => {
    const body = (id: string) => ({
      projectId: id,
      title: 'Sneaky',
      assigneeId: UNKNOWN,
      due: '2030-01-01T09:00',
    });
    const routes = (id: string): [string, Method, string, object?][] => [
      ['GET /projects/:projectId/tasks', 'GET', `/projects/${id}/tasks`],
      ['POST /projects/:projectId/tasks', 'POST', `/projects/${id}/tasks`, body(id)],
      [
        'PATCH /projects/:projectId/tasks/:id',
        'PATCH',
        `/projects/${id}/tasks/${UNKNOWN}`,
        { projectId: id, title: 'Sneaky' },
      ],
      [
        'POST /projects/:projectId/tasks/:id/done',
        'POST',
        `/projects/${id}/tasks/${UNKNOWN}/done`,
        { projectId: id },
      ],
    ];
    const list = await call(
      'GET /projects/:projectId/tasks',
      'GET',
      `/projects/${w.a.projectId}/tasks`,
    );
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(w.b.projectId);
    expect(list.body).not.toContain(w.b.leadId);
    expect(list.json().tasks.length).toBeGreaterThan(0);
    const bTask = (
      await db.query('select id from tasks where project_id = $1 limit 1', [w.b.projectId])
    ).rows[0].id as string;
    for (const [method, suffix] of [
      ['PATCH', ''],
      ['POST', '/done'],
    ] as const) {
      const res = await call(
        `${method} /projects/:projectId/tasks/:id${suffix}`,
        method,
        `/projects/${w.a.projectId}/tasks/${bTask}${suffix}`,
        { projectId: w.a.projectId, ...(method === 'PATCH' ? { title: 'Sneaky' } : {}) },
      );
      expect(res.statusCode).toBe(404);
    }
    for (const [key, method, url, payload] of routes(w.b.projectId)) {
      const foreign = await expectHidden(key, method, url, payload);
      const unknownPayload = payload
        ? JSON.parse(JSON.stringify(payload).replaceAll(w.b.projectId, UNKNOWN))
        : undefined;
      const unknown = await app.inject({
        method,
        url: url.replaceAll(w.b.projectId, UNKNOWN),
        headers: asSession(token),
        payload: unknownPayload,
      });
      expect(unknown.statusCode, key).toBe(404);
      expect(foreign.json(), key).toEqual(unknown.json());
    }
  });

  it('tickets: own project only, no list without a project, and never a status change (R19)', async () => {
    const list = await call('GET /tickets', 'GET', `/tickets?projectId=${w.a.projectId}`);
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(w.b.projectId);
    expect(list.json().rows.length).toBeGreaterThan(0);
    await expectForbidden('GET /tickets', 'GET', '/tickets');
    await expectHidden('GET /tickets', 'GET', `/tickets?projectId=${w.b.projectId}`);

    const ticketOf = async (projectId: string) =>
      (await db.query('select id from support_tickets where project_id = $1 limit 1', [projectId]))
        .rows[0].id as string;
    const [aTicket, bTicket] = [await ticketOf(w.a.projectId), await ticketOf(w.b.projectId)];
    for (const projectId of [w.a.projectId, w.b.projectId]) {
      await expectHidden('GET /tickets/:id', 'GET', `/tickets/${bTicket}?projectId=${projectId}`);
    }
    await expectHidden('POST /tickets', 'POST', '/tickets', {
      projectId: w.b.projectId,
      clientRequestId: UNKNOWN,
      subject: 'Sneaky',
      message: 'Sneaky',
    });
    await expectForbidden('POST /tickets/:id/status', 'POST', `/tickets/${aTicket}/status`, {
      projectId: w.a.projectId,
      status: 'resolved',
    });
  });

  it('automation settings are staff-only: 403 on A, hidden on B', async () => {
    const body = { roundRobin: false, firstReplyMinutes: 30 };
    const rule = {
      trigger: 'new_lead',
      conditions: { sources: ['meta'] },
      actions: [{ kind: 'notify' }],
      enabled: true,
    };
    const routes = (id: string): [string, Method, string, object?][] => [
      ['GET /projects/:projectId/automation', 'GET', `/projects/${id}/automation`],
      ['PATCH /projects/:projectId/automation', 'PATCH', `/projects/${id}/automation`, body],
      ['GET /projects/:projectId/automation/rules', 'GET', `/projects/${id}/automation/rules`],
      [
        'POST /projects/:projectId/automation/rules',
        'POST',
        `/projects/${id}/automation/rules`,
        rule,
      ],
      [
        'PATCH /projects/:projectId/automation/rules/:ruleId',
        'PATCH',
        `/projects/${id}/automation/rules/${UNKNOWN}`,
        { enabled: false },
      ],
    ];
    for (const [key, method, url, payload] of routes(w.a.projectId)) {
      await expectForbidden(key, method, url, payload);
    }
    for (const [key, method, url, payload] of routes(w.b.projectId)) {
      const foreign = await expectHidden(key, method, url, payload);
      const unknown = await app.inject({
        method,
        url: url.replaceAll(w.b.projectId, UNKNOWN),
        headers: asSession(token),
        payload,
      });
      expect(unknown.statusCode, key).toBe(404);
      expect(foreign.json(), key).toEqual(unknown.json());
    }
  });

  it('tour progress is the caller’s own row, and reset is refused', async () => {
    const listed = await call('GET /me/tours', 'GET', '/me/tours');
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({ tours: [] });
    expect(listed.body).not.toContain(w.b.projectId);
    expect(listed.body).not.toContain(w.b.leadId);

    const saved = await call('PUT /me/tours/:tourId', 'PUT', '/me/tours/welcome', {
      version: 1,
      status: 'in_progress',
      stepIndex: 0,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      tourId: 'welcome',
      version: 1,
      status: 'in_progress',
      stepIndex: 0,
    });
    expect(saved.body).not.toContain(w.b.leadId);

    const unknown = await call('PUT /me/tours/:tourId', 'PUT', '/me/tours/other', {
      version: 1,
      status: 'skipped',
      stepIndex: 0,
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toEqual({ error: { code: 'tour_unknown' } });
    expect(unknown.body).not.toContain(w.b.leadId);

    await expectForbidden(
      'POST /users/:userId/tours/:tourId/reset',
      'POST',
      `/users/${UNKNOWN}/tours/welcome/reset`,
    );
  });

  it('anon and pending routes are registered and do not accept this active session as a code step', async () => {
    const badToken = 'A'.repeat(43);
    const anon: [string, Method, string, object][] = [
      [
        'POST /auth/reset/request',
        'POST',
        '/auth/reset/request',
        { email: 'nobody-r1@test.local' },
      ],
      [
        'POST /auth/reset/confirm',
        'POST',
        '/auth/reset/confirm',
        { token: badToken, password: 'short' },
      ],
      ['POST /auth/invite/inspect', 'POST', '/auth/invite/inspect', { token: badToken }],
      [
        'POST /auth/invite/accept',
        'POST',
        '/auth/invite/accept',
        { token: badToken, password: 'short' },
      ],
    ];
    for (const [key, method, url, payload] of anon) {
      const res = await call(key, method, url, payload);
      // reset/request is always 200. The others reject a short password (422) or a forged token (404).
      expect(res.statusCode, key).toBe(
        key.endsWith('request') ? 200 : key.endsWith('inspect') ? 404 : 422,
      );
      expect(res.body, key).not.toContain(w.b.leadId);
      expect(res.body, key).not.toContain(w.b.projectId);
    }
    // Login is already exercised by signIn.
    touched.add('POST /auth/login');

    const verify = await call('POST /auth/code/verify', 'POST', '/auth/code/verify', {
      code: '000000',
    });
    expect(verify.statusCode).toBe(401);
    const resend = await call('POST /auth/code/send', 'POST', '/auth/code/send', {});
    expect(resend.statusCode).toBe(401);

    const me = await call('PATCH /me', 'PATCH', '/me', { locale: 'en' });
    expect(me.statusCode).toBe(200);
    expect(me.json().projectIds).toEqual([w.a.projectId]);

    const out = await call('POST /auth/logout', 'POST', '/auth/logout', {});
    expect(out.statusCode).toBe(200);
  });

  it('every registered route was requested', () => {
    // The phone's /m/v1 routes carry their own isolation cases and their own closing sentinel (mobile.test.ts).
    const missing = [...routeSpecs.entries()]
      .filter(([key, spec]) => spec.channel !== 'mobile' && !touched.has(key))
      .map(([key]) => key);
    expect(missing, 'add a case for each new route').toEqual([]);
    expect(routeSpecs.size).toBeGreaterThan(20);
  });
});
