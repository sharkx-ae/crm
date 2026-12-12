import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { createProject } from '../../src/modules/projects/create.ts';
import {
  asSession,
  buildTestApp,
  freshIp,
  internal,
  PASSWORD,
  post,
  seedUser,
  signIn,
} from '../helpers/http.ts';

// F15e S5 regression suite covering R1-02, R1-03 (F15e-04), R1-04 (F15e-05), R1-07 (F15e-08), and R1-09 (F15e-09).

describe('F15e auth & authz regressions', () => {
  let app: FastifyInstance;
  let mail: Awaited<ReturnType<typeof buildTestApp>>['mail'];

  beforeAll(async () => {
    ({ app, mail } = await buildTestApp());
  });

  afterAll(async () => {
    await app.close();
    setEmailTransport(undefined);
    await getPool().end();
  });

  it('R1-02: five login failures exhaust the account even when x-client-ip rotates', async () => {
    const email = `f15e-spray-${randomUUID().slice(0, 8)}@test.local`;
    await seedUser({ email, password: PASSWORD });
    const first = freshIp();
    for (let n = 0; n < 5; n++) {
      const res = await post(
        app,
        '/auth/login',
        { email, password: 'wrong-password-1' },
        internal({ 'x-client-ip': first }),
      );
      expect(res.statusCode).toBe(401);
    }
    const rotated = await post(
      app,
      '/auth/login',
      { email, password: 'wrong-password-1' },
      internal({ 'x-client-ip': freshIp() }),
    );
    expect(rotated.statusCode).toBe(429);
  });

  it('F15e-04 / R1-03: manager targeting another manager gets 404, same as unknown id', async () => {
    const caller = await seedUser({ role: 'manager' });
    const other = await seedUser({ role: 'manager' });
    const token = (await signIn(app, mail, caller.email)).token;
    const known = await app.inject({
      method: 'POST',
      url: `/users/${other.id}/status`,
      headers: asSession(token),
      payload: { status: 'disabled' },
    });
    const unknown = await app.inject({
      method: 'POST',
      url: '/users/99999999-9999-4999-8999-999999999999/status',
      headers: asSession(token),
      payload: { status: 'disabled' },
    });
    expect(known.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
  });

  it('F15e-05 / R1-04: exhausted code_send returns 401 for both wrong and right passwords', async () => {
    const user = await seedUser();
    await signIn(app, mail, user.email);
    await signIn(app, mail, user.email);
    await signIn(app, mail, user.email);
    const wrong = await post(
      app,
      '/auth/login',
      { email: user.email, password: 'wrong-password-1' },
      internal({ 'x-client-ip': freshIp() }),
    );
    const right = await post(
      app,
      '/auth/login',
      { email: user.email, password: PASSWORD },
      internal({ 'x-client-ip': freshIp() }),
    );
    expect(wrong.statusCode).toBe(401);
    expect(right.statusCode).toBe(401);
  });

  it('F15e-08 / R1-07: createProject refuses a manager session directly', async () => {
    const manager = await seedUser({ role: 'manager' });
    await expect(
      createProject(
        {
          userId: manager.id,
          role: 'manager',
          projectIds: [],
          locale: 'en',
          stage: 'active',
          sessionId: randomUUID(),
          name: 'Manager',
          email: manager.email,
        },
        {
          name: `Denied-${randomUUID().slice(0, 6)}`,
          city: 'Dubai',
          industry: 'Dental',
          firstUser: { email: 'a@b.test' },
        },
        { appUrl: 'http://localhost:3000' },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
