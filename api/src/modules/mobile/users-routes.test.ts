import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { asSession, freshIp, seedUser, signIn } from '../../../tests/helpers/http.ts';
import { buildPhone, type PhoneRole } from '../../../tests/helpers/mobile.ts';
import type { UserSummary } from '../../contracts/auth.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';

// M17 S1 and M19 S2: client users and the team on the phone, as the four people of M13 S2.
let phone: Awaited<ReturnType<typeof buildPhone>>;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
});
afterAll(async () => {
  await db.end();
  await phone.close();
});

const mail = () => `invite-${randomUUID().slice(0, 8)}@test.local`;
const clientInvite = (projectId: string, email = mail()) => ({
  kind: 'client' as const,
  projectId,
  name: 'Nadia Rahman',
  email,
});
const managerInvite = (email = mail()) => ({ kind: 'manager' as const, name: 'Marc Rey', email });
const audits = async (action: string, userId?: string) =>
  Number(
    (
      await db.query(
        'select count(*) as n from audit_log where action = $1 and ($2::uuid is null or entity_id::uuid = $2)',
        [action, userId ?? null],
      )
    ).rows[0].n,
  );
const userRows = async (email: string) =>
  Number((await db.query('select count(*) as n from users where email = $1', [email])).rows[0].n);
const statusOf = async (id: string) =>
  (await db.query('select status from users where id = $1', [id])).rows[0]?.status as
    | string
    | undefined;
const listClient = async (role: PhoneRole, projectId: string) =>
  (
    (await phone.as(role, 'GET', `/users?kind=client&projectId=${projectId}`)).json() as {
      users: UserSummary[];
    }
  ).users;
const staff = ['superAdmin', 'manager'] as const;

describe('actions that depend on the input', () => {
  // The parity test of mobile.test.ts asks with one kind and one id. Here every id is its own and both kinds are asked.
  type Ask = (i: unknown) => { action: string; projectId?: string };
  const input = (kind: string) => ({
    body: { kind, projectId: 'body-project', to: 'mql', ownerId: null, text: 't' },
    query: { kind, projectId: 'query-project' },
    params: { id: 'the-id', projectId: 'path-project', userId: 'the-user' },
  });
  const actionOf = (label: string) => routeSpecs.get(label)?.action;

  it('every phone route asks for the same action on the same project as its web twin', () => {
    const asked: string[] = [];
    for (const [label, spec] of routeSpecs) {
      const web = actionOf(label.replace(' /m/v1', ' '));
      if (spec.channel !== 'mobile' || web === undefined) continue;
      for (const kind of ['manager', 'client']) {
        const [m, w] = [spec.action, web].map((a) =>
          typeof a === 'function' ? (a as Ask)(input(kind)) : a,
        );
        expect(m, `${label} ${kind}`).toEqual(w);
      }
      if (typeof web === 'function') asked.push(label);
    }
    for (const label of [
      'GET /m/v1/users',
      'POST /m/v1/users/invite',
      'DELETE /m/v1/projects/:projectId/client-users/:id',
    ])
      expect(asked).toContain(label);
  });

  it('managers need user.manage; client users clientuser.manage on the project that is named', () => {
    for (const [label, projectId] of [
      ['GET /m/v1/users', 'query-project'],
      ['POST /m/v1/users/invite', 'body-project'],
    ] as const) {
      const ask = actionOf(label) as Ask;
      expect(ask(input('manager')), label).toEqual({ action: 'user.manage' });
      expect(ask(input('client')), label).toEqual({ action: 'clientuser.manage', projectId });
    }
  });
});

describe('GET /m/v1/users', () => {
  it('staff list the client users of a project, the same answer as on the web', async () => {
    const { a, b } = phone.world;
    for (const role of staff) {
      const users = await listClient(role, a.projectId);
      expect(users.length).toBeGreaterThan(0);
      expect(users.every((u) => u.role === 'client' && u.projectId === a.projectId)).toBe(true);
      // nobody who is only in project B
      const ofB = await listClient(role, b.projectId);
      expect(users.map((u) => u.id)).not.toContain(ofB[0]?.id);
    }
    const token = (await signIn(phone.app, phone.mail, (await seedUser()).email)).token;
    const url = `/users?kind=client&projectId=${a.projectId}`;
    const web = await phone.app.inject({ method: 'GET', url, headers: asSession(token) });
    expect((await listClient('manager', a.projectId)).length).toBe(web.json().users.length);
    expect((await phone.as('manager', 'GET', url)).json()).toEqual(web.json());
  });

  it('a client user gets 403 on its own project and 404 on another', async () => {
    const { a } = phone.world;
    const url = `/users?kind=client&projectId=${a.projectId}`;
    expect((await phone.as('client', 'GET', url)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'GET', url)).statusCode).toBe(404);
  });

  it('only the super admin lists the managers, and is not in the list', async () => {
    const res = await phone.as('superAdmin', 'GET', '/users?kind=manager');
    expect(res.statusCode).toBe(200);
    const users = (res.json() as { users: UserSummary[] }).users;
    expect(users.length).toBeGreaterThan(0);
    expect(users.every((u) => u.role === 'manager')).toBe(true);
    for (const role of ['manager', 'client', 'otherClient'] as const) {
      expect((await phone.as(role, 'GET', '/users?kind=manager')).statusCode).toBe(403);
    }
  });
});

describe('POST /m/v1/users/invite', () => {
  it('staff invite a client user: an Invited row, one mail, one audit row', async () => {
    const { a } = phone.world;
    for (const role of staff) {
      const body = clientInvite(a.projectId);
      const sent = phone.mail.sent.length;
      const res = await phone.as(role, 'POST', '/users/invite', body);
      expect(res.statusCode, res.body).toBe(200);
      const user = res.json() as UserSummary;
      expect(user).toMatchObject({ status: 'invited', projectId: a.projectId, email: body.email });
      expect(user.inviteExpiresAt).not.toBeNull();
      expect(phone.mail.sent.length).toBe(sent + 1);
      expect(await audits('user.invited', user.id)).toBe(1);
    }
  });

  it('someone already in another project is added at once: active, and it says so', async () => {
    const { a, b } = phone.world;
    const u = await seedUser({ role: 'client', projectId: b.projectId });
    const res = await phone.as('manager', 'POST', '/users/invite', {
      ...clientInvite(a.projectId, u.email),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'active', id: u.id });
    const listed = (await listClient('manager', a.projectId)).find((x) => x.id === u.id);
    expect(listed?.otherProjects).toBe(1);
  });

  it('a client user cannot invite anyone (403 own, 404 other), and a manager cannot invite a manager', async () => {
    const { a } = phone.world;
    const before = await audits('user.invited');
    const body = clientInvite(a.projectId);
    expect((await phone.as('client', 'POST', '/users/invite', body)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'POST', '/users/invite', body)).statusCode).toBe(404);
    const manager = managerInvite();
    for (const role of ['manager', 'client', 'otherClient'] as const) {
      expect((await phone.as(role, 'POST', '/users/invite', manager)).statusCode).toBe(403);
    }
    expect(await userRows(body.email)).toBe(0);
    expect(await userRows(manager.email)).toBe(0);
    expect(await audits('user.invited')).toBe(before);
    expect((await phone.as('superAdmin', 'POST', '/users/invite', manager)).statusCode).toBe(200);
  });

  it('an email that already has an account is a 409, a bad body 422', async () => {
    const { a } = phone.world;
    const body = clientInvite(a.projectId);
    expect((await phone.as('manager', 'POST', '/users/invite', body)).statusCode).toBe(200);
    const m = managerInvite((await seedUser()).email);
    expect((await phone.as('superAdmin', 'POST', '/users/invite', m)).statusCode).toBe(409);
    const bad = { ...body, email: 'nope' };
    expect((await phone.as('manager', 'POST', '/users/invite', bad)).statusCode).toBe(422);
  });

  it('the limits are the web limits: 5 an hour per address, counted across both', async () => {
    const { a } = phone.world;
    const body = clientInvite(a.projectId);
    const token = (await signIn(phone.app, phone.mail, (await seedUser()).email)).token;
    for (let i = 0; i < 3; i++) {
      const web = await phone.app.inject({
        method: 'POST',
        url: '/users/invite',
        headers: asSession(token),
        payload: body,
        remoteAddress: freshIp(),
      });
      expect(web.statusCode, web.body).toBe(200);
    }
    for (let i = 0; i < 2; i++) {
      expect((await phone.as('manager', 'POST', '/users/invite', body)).statusCode).toBe(200);
    }
    expect((await phone.as('manager', 'POST', '/users/invite', body)).statusCode).toBe(429);
    // Sent again and again (a lost answer): a new link each time, never a second person.
    expect(await userRows(body.email)).toBe(1);
  });

  it('the limits are the web limits: 20 an hour per person', async () => {
    const { a, manager } = phone.world;
    const person = await seedUser();
    const token = (await signIn(phone.app, phone.mail, person.email)).token;
    await withSystem(null, async (tx) => {
      for (let i = 0; i < rules.inviteActor.limit; i++) {
        await hit(tx, rateKey('invite_actor', person.id), rules.inviteActor);
      }
    });
    const res = await phone.app.inject({
      method: 'POST',
      url: '/m/v1/users/invite',
      headers: { authorization: `Bearer ${token}` },
      payload: clientInvite(a.projectId),
      remoteAddress: freshIp(),
    });
    expect(res.statusCode).toBe(429);
    expect(manager).not.toBe(person.id);
  });
});

describe('POST /m/v1/users/:id/invite', () => {
  it('staff send the invite again: a new mail and one audit row each time', async () => {
    const { a } = phone.world;
    const u = await seedUser({
      role: 'client',
      projectId: a.projectId,
      status: 'invited',
      password: null,
    });
    const sent = phone.mail.sent.length;
    const res = await phone.as('manager', 'POST', `/users/${u.id}/invite`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().inviteExpiresAt).not.toBeNull();
    expect(phone.mail.sent.length).toBe(sent + 1);
    expect(await audits('user.invited', u.id)).toBe(1);
  });

  it('refuses a client user, a manager acting on a manager, and someone who joined: nothing written', async () => {
    const { a } = phone.world;
    const invited = await seedUser({ status: 'invited', password: null });
    const active = await seedUser({ role: 'client', projectId: a.projectId });
    const sent = phone.mail.sent.length;
    for (const role of ['client', 'otherClient'] as const) {
      expect((await phone.as(role, 'POST', `/users/${invited.id}/invite`)).statusCode).toBe(403);
    }
    expect((await phone.as('manager', 'POST', `/users/${invited.id}/invite`)).statusCode).toBe(404);
    expect((await phone.as('manager', 'POST', `/users/${active.id}/invite`)).statusCode).toBe(409);
    expect((await phone.as('manager', 'POST', `/users/${randomUUID()}/invite`)).statusCode).toBe(
      404,
    );
    expect(phone.mail.sent.length).toBe(sent);
    expect(await audits('user.invited', invited.id)).toBe(0);
    expect((await phone.as('superAdmin', 'POST', `/users/${invited.id}/invite`)).statusCode).toBe(
      200,
    );
  });
});

describe('POST /m/v1/users/:id/status', () => {
  it('staff disable and enable a client user; disabling ends the person sessions', async () => {
    const { a } = phone.world;
    for (const role of staff) {
      const u = await seedUser({ role: 'client', projectId: a.projectId });
      const token = (await signIn(phone.app, phone.mail, u.email)).token;
      const me = () =>
        phone.app.inject({
          method: 'GET',
          url: '/m/v1/me',
          headers: { authorization: `Bearer ${token}` },
          remoteAddress: freshIp(),
        });
      expect((await me()).statusCode).toBe(200);
      const off = await phone.as(role, 'POST', `/users/${u.id}/status`, {
        status: 'disabled',
        projectId: a.projectId,
      });
      expect(off.statusCode, off.body).toBe(200);
      expect((await me()).statusCode).toBe(401);
      const on = await phone.as(role, 'POST', `/users/${u.id}/status`, {
        status: 'active',
        projectId: a.projectId,
      });
      expect(on.json().status).toBe('active');
      expect(await audits('user.status_changed', u.id)).toBe(2);
    }
  });

  it('only the super admin disables a manager; the refused write nothing', async () => {
    const { a, b } = phone.world;
    const m = await seedUser();
    const c = await seedUser({ role: 'client', projectId: a.projectId });
    const body = { status: 'disabled' };
    for (const role of ['client', 'otherClient'] as const) {
      expect((await phone.as(role, 'POST', `/users/${c.id}/status`, body)).statusCode).toBe(403);
    }
    expect((await phone.as('manager', 'POST', `/users/${m.id}/status`, body)).statusCode).toBe(404);
    // a person of project A named through project B
    expect(
      (
        await phone.as('manager', 'POST', `/users/${c.id}/status`, {
          ...body,
          projectId: b.projectId,
        })
      ).statusCode,
    ).toBe(404);
    expect(await statusOf(m.id)).toBe('active');
    expect(await statusOf(c.id)).toBe('active');
    expect(await audits('user.status_changed', m.id)).toBe(0);
    expect(await audits('user.status_changed', c.id)).toBe(0);
    expect((await phone.as('superAdmin', 'POST', `/users/${m.id}/status`, body)).statusCode).toBe(
      200,
    );
  });

  it('nobody disables the super admin, themselves included', async () => {
    const { superAdmin } = phone.world;
    const res = await phone.as('superAdmin', 'POST', `/users/${superAdmin}/status`, {
      status: 'disabled',
    });
    expect([404, 409]).toContain(res.statusCode);
    expect(await statusOf(superAdmin)).toBe('active');
  });
});

describe('DELETE /m/v1/projects/:projectId/client-users/:id', () => {
  const remove = (role: PhoneRole, projectId: string, id: string) =>
    phone.as(role, 'DELETE', `/projects/${projectId}/client-users/${id}`);

  it('the last project deletes the user; with another project only this one goes', async () => {
    const { a, b } = phone.world;
    const only = await seedUser({ role: 'client', projectId: a.projectId });
    expect((await remove('manager', a.projectId, only.id)).statusCode).toBe(200);
    expect(await statusOf(only.id)).toBeUndefined();
    expect(await audits('user.deleted', only.id)).toBe(1);

    const both = await seedUser({ role: 'client', projectId: b.projectId });
    await phone.as('manager', 'POST', '/users/invite', clientInvite(a.projectId, both.email));
    expect((await remove('superAdmin', a.projectId, both.id)).statusCode).toBe(200);
    expect(await statusOf(both.id)).toBe('active');
    expect(await audits('user.removed_from_project', both.id)).toBe(1);
    expect((await listClient('manager', b.projectId)).map((u) => u.id)).toContain(both.id);
    expect((await listClient('manager', a.projectId)).map((u) => u.id)).not.toContain(both.id);
  });

  it('the number of projects is counted at the delete, not taken from the list the phone holds', async () => {
    const { a, b } = phone.world;
    const u = await seedUser({ role: 'client', projectId: b.projectId });
    await phone.as('manager', 'POST', '/users/invite', clientInvite(a.projectId, u.email));
    const held = (await listClient('manager', a.projectId)).find((x) => x.id === u.id);
    expect(held?.otherProjects).toBe(1);
    // Taken out of the other project meanwhile: this was the last one, so the account goes, as on the web.
    expect((await remove('superAdmin', b.projectId, u.id)).statusCode).toBe(200);
    expect((await remove('manager', a.projectId, u.id)).statusCode).toBe(200);
    expect(await statusOf(u.id)).toBeUndefined();
    expect(await audits('user.deleted', u.id)).toBe(1);
  });

  it('refuses a client user (403 own, 404 other) and a user of A through B (404): nothing written', async () => {
    const { a, b } = phone.world;
    const u = await seedUser({ role: 'client', projectId: a.projectId });
    expect((await remove('client', a.projectId, u.id)).statusCode).toBe(403);
    expect((await remove('otherClient', a.projectId, u.id)).statusCode).toBe(404);
    expect((await remove('manager', b.projectId, u.id)).statusCode).toBe(404);
    expect(await statusOf(u.id)).toBe('active');
    expect(await audits('user.deleted', u.id)).toBe(0);
  });

  it('the phone cannot delete a manager: there is no route', async () => {
    const m = await seedUser();
    const res = await phone.as('superAdmin', 'DELETE', `/users/${m.id}`);
    expect(res.statusCode).toBe(404);
    expect(routeSpecs.has('DELETE /m/v1/users/:id')).toBe(false);
    expect(await statusOf(m.id)).toBe('active');
  });
});

describe('POST /m/v1/users/:userId/tours/:tourId/reset', () => {
  const reset = (role: PhoneRole, id: string, tour = 'welcome') =>
    phone.as(role, 'POST', `/users/${id}/tours/${tour}/reset`);

  it('only the super admin resets a tour, with one audit row', async () => {
    const m = await seedUser();
    for (const role of ['manager', 'client', 'otherClient'] as const) {
      expect((await reset(role, m.id)).statusCode).toBe(403);
    }
    expect(await audits('tour.reset', m.id)).toBe(0);
    expect((await reset('superAdmin', m.id)).statusCode).toBe(200);
    expect(await audits('tour.reset', m.id)).toBe(1);
  });

  it('an unknown person is 404, an unknown tour is refused', async () => {
    expect((await reset('superAdmin', randomUUID())).statusCode).toBe(404);
    expect((await reset('superAdmin', (await seedUser()).id, 'nope')).statusCode).toBe(400);
  });
});
