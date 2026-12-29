import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { buildPhone } from '../../../tests/helpers/mobile.ts';
import type { ProjectsHomeResponse } from '../../contracts/projects.ts';

// M19 S1: the client projects of the agency through the phone, as the four people of M13 S2.
let phone: Awaited<ReturnType<typeof buildPhone>>;
let A: string;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  phone = await buildPhone();
  A = phone.world.a.projectId;
});
afterAll(async () => {
  await db.end();
  await phone.close();
});

const project = (name: string, extra: object = {}) => ({
  name,
  city: 'Dubai',
  industry: 'Fitness',
  businessType: 'b2c',
  ...extra,
});
const auditsOf = async (projectId: string, action: string) =>
  Number(
    (
      await db.query('select count(*) as n from audit_log where project_id = $1 and action = $2', [
        projectId,
        action,
      ])
    ).rows[0].n,
  );
const home = async (role: 'superAdmin' | 'manager', q = ''): Promise<ProjectsHomeResponse> => {
  const res = await phone.as(role, 'GET', `/projects${q}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

describe('the list', () => {
  it('staff see every client project; the totals ignore the search', async () => {
    const all = await home('manager');
    expect(all.rows.map((r) => r.id)).toEqual(expect.arrayContaining([A, phone.world.b.projectId]));
    const none = await home('superAdmin', `?q=${randomUUID()}`);
    expect(none.rows).toEqual([]);
    expect(none.totals).toEqual(all.totals);
  });

  it('a client user gets 403, on the list and on creating', async () => {
    for (const role of ['client', 'otherClient'] as const) {
      expect((await phone.as(role, 'GET', '/projects')).statusCode).toBe(403);
      expect((await phone.as(role, 'POST', '/projects', project('No'))).statusCode).toBe(403);
    }
  });

  it('the icon: read by whoever may read the client project, 404 for the rest', async () => {
    await db.query(
      "update projects set favicon = '\\x89504e47'::bytea, favicon_type = 'image/png', favicon_at = now() where id = $1",
      [A],
    );
    for (const role of ['superAdmin', 'manager', 'client'] as const) {
      const res = await phone.as(role, 'GET', `/projects/${A}/favicon`);
      expect(res.statusCode, `${role}: ${res.body}`).toBe(200);
      expect(res.json()).toMatchObject({ mediaType: 'image/png' });
    }
    expect((await phone.as('otherClient', 'GET', `/projects/${A}/favicon`)).statusCode).toBe(404);
  });
});

describe('one client project', () => {
  it('its details, for whoever may read it; 404 for the rest', async () => {
    for (const role of ['superAdmin', 'manager', 'client'] as const) {
      const res = await phone.as(role, 'GET', `/projects/${A}`);
      expect(res.statusCode, `${role}: ${res.body}`).toBe(200);
      expect(res.json()).toMatchObject({ id: A, businessType: 'b2c' });
    }
    expect((await phone.as('otherClient', 'GET', `/projects/${A}`)).statusCode).toBe(404);
  });
});

describe('creating and editing', () => {
  it('the super admin creates one, with and without a first user; a manager gets 403', async () => {
    const plain = `Palm ${randomUUID().slice(0, 8)}`;
    expect((await phone.as('manager', 'POST', '/projects', project(plain))).statusCode).toBe(403);

    const res = await phone.as('superAdmin', 'POST', '/projects', project(plain));
    expect(res.statusCode, res.body).toBe(200);
    expect(await auditsOf(res.json().projectId, 'project.created')).toBe(1);
    expect(res.json().firstUserStatus).toBeUndefined();

    const sent = phone.mail.sent.length;
    const email = `owner-${randomUUID().slice(0, 8)}@test.local`;
    const withUser = await phone.as(
      'superAdmin',
      'POST',
      '/projects',
      project(`${plain} two`, { firstUser: { email } }),
    );
    expect(withUser.json()).toMatchObject({ firstUserStatus: 'invited' });
    expect(phone.mail.sent.length).toBe(sent + 1);

    // The app puts the message beside the field the api names.
    const again = await phone.as('superAdmin', 'POST', '/projects', project(plain));
    expect(again.statusCode).toBe(409);
    expect(again.json().error.details).toMatchObject({ field: 'name' });
    expect((await home('manager', `?q=${encodeURIComponent(plain)}`)).rows).toHaveLength(2);
  });

  it('both staff roles edit the details, a client user does not', async () => {
    const path = `/projects/${A}/details`;
    const body = {
      projectId: A,
      name: `A ${randomUUID().slice(0, 8)}`,
      city: 'Morocco',
      industry: 'Travel',
    };
    const before = await auditsOf(A, 'project.updated');
    for (const role of ['manager', 'superAdmin'] as const) {
      const res = await phone.as(role, 'PATCH', path, { ...body, industry: role });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ name: body.name, city: 'Morocco', industry: role });
    }
    expect(await auditsOf(A, 'project.updated')).toBe(before + 2);
    expect((await phone.as('client', 'PATCH', path, body)).statusCode).toBe(403);
    expect((await phone.as('otherClient', 'PATCH', path, body)).statusCode).toBe(404);
  });

  it('a body for another client project than the path changes neither; a refused create leaves no trace', async () => {
    const B = phone.world.b.projectId;
    const names = async () =>
      (await db.query('select id, name, city from projects order by id')).rows as unknown[];
    const audits = async () =>
      Number(
        (
          await db.query(
            "select count(*) as n from audit_log where action in ('project.created', 'project.updated')",
          )
        ).rows[0].n,
      );
    const before = [await names(), await audits()];
    const body = { projectId: A, name: 'Swapped', city: 'Dubai', industry: 'Travel' };
    expect((await phone.as('manager', 'PATCH', `/projects/${B}/details`, body)).statusCode).toBe(
      404,
    );
    for (const role of ['manager', 'client', 'otherClient'] as const)
      expect((await phone.as(role, 'POST', '/projects', project('Refused'))).statusCode).toBe(403);
    const same = { name: 'Taken', email: 'not an email' };
    expect(
      (
        await phone.as(
          'superAdmin',
          'POST',
          '/projects',
          project(same.name, { firstUser: { email: same.email } }),
        )
      ).statusCode,
    ).toBe(422);
    expect([await names(), await audits()]).toEqual(before);
  });

  it('deleting a client project or a manager has no phone route (it stays on the web)', async () => {
    for (const path of [`/projects/${A}`, `/users/${phone.world.manager}`]) {
      const res = await phone.as('superAdmin', 'DELETE', path);
      expect(res.statusCode, path).toBe(404);
    }
    expect((await home('manager')).rows.map((r) => r.id)).toContain(A);
  });
});
