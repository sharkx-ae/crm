import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import * as s from '../../src/db/schema/index.ts';
import { memoryTransport, setEmailTransport } from '../../src/lib/email/index.ts';
import { withTenant } from '../../src/lib/tenant/index.ts';
import { confirmReset } from '../../src/modules/auth/service.ts';
import { acceptInvite } from '../../src/modules/auth/users.ts';
import { leads } from '../../src/modules/leads/schema.ts';
import { createProject } from '../../src/modules/projects/create.ts';
import { rawClient, seedWorld, type World } from '../helpers/db.ts';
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

// These tests assert the safe behaviour. They fail on the current tree; that failure is the proof.
// They are not part of `pnpm test`. Run: pnpm exec vitest run --config vitest.poc.config.ts

const { hashCalls } = vi.hoisted(() => ({ hashCalls: [] as string[] }));
vi.mock('../../src/modules/auth/password.ts', async () => {
  const actual = await vi.importActual<typeof import('../../src/modules/auth/password.ts')>(
    '../../src/modules/auth/password.ts',
  );
  return {
    ...actual,
    hashNewPassword: async (pw: string) => {
      hashCalls.push(pw);
      return `scrypt$fake$${pw.length}`;
    },
  };
});

describe('reset and invite do not hash until the token is valid', () => {
  const token = 'A'.repeat(43);
  const password = 'Correct-horse-1234';

  it('POST /auth/reset/confirm hashes only after consumeToken succeeds', async () => {
    hashCalls.length = 0;
    await expect(confirmReset({ token, password })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(hashCalls, 'scrypt ran before the token lookup').toEqual([]);
  });

  it('POST /auth/invite/accept hashes only after consumeToken succeeds', async () => {
    hashCalls.length = 0;
    await expect(acceptInvite({ token, password })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(hashCalls, 'scrypt ran before the token lookup').toEqual([]);
  });
});

describe('login limits cannot be reset by x-client-ip', () => {
  let app: FastifyInstance;
  const email = `spray-${randomUUID().slice(0, 8)}@test.local`;

  beforeAll(async () => {
    ({ app } = await buildTestApp());
    await seedUser({ email, password: PASSWORD });
  });
  afterAll(async () => {
    await app.close();
    setEmailTransport(undefined);
  });

  it('five failures on one IP exhaust the account for every other forwarded IP', async () => {
    const first = freshIp();
    for (let n = 0; n < 5; n++) {
      const res = await post(
        app,
        '/auth/login',
        { email, password: 'wrong-password-1' },
        internal({ 'x-client-ip': first }),
      );
      expect(res.statusCode, `attempt ${n + 1}`).toBe(401);
    }
    const rotated = await post(
      app,
      '/auth/login',
      { email, password: 'wrong-password-1' },
      internal({ 'x-client-ip': freshIp() }),
    );
    expect(rotated.statusCode, 'a new x-client-ip must not open a fresh bucket').toBe(429);
  });
});

describe('a correct password is not distinguishable when code sending is exhausted', () => {
  let app: FastifyInstance;
  let mail: Awaited<ReturnType<typeof buildTestApp>>['mail'];

  beforeAll(async () => {
    ({ app, mail } = await buildTestApp());
  });
  afterAll(async () => {
    await app.close();
    setEmailTransport(undefined);
  });

  it('wrong and right passwords answer the same status', async () => {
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
    expect(right.statusCode).toBe(wrong.statusCode);
  });
});

describe('POST /users/:id/status does not reveal which staff ids exist', () => {
  let app: FastifyInstance;
  let mail: Awaited<ReturnType<typeof buildTestApp>>['mail'];

  beforeAll(async () => {
    ({ app, mail } = await buildTestApp());
  });
  afterAll(async () => {
    await app.close();
    setEmailTransport(undefined);
  });

  it('a manager gets the same status for a real manager and for a random id', async () => {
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
    expect(known.statusCode).toBe(unknown.statusCode);
  });
});

describe('createProject re-checks can()', () => {
  let w: World;
  const db = rawClient();

  beforeAll(async () => {
    await db.connect();
    w = await seedWorld();
    setEmailTransport(memoryTransport());
  });
  afterAll(async () => {
    await db.end();
  });

  it('a manager cannot create a client by calling the service', async () => {
    await expect(
      createProject(
        {
          userId: w.manager,
          role: 'manager',
          projectIds: [],
          locale: 'en',
          stage: 'active',
          sessionId: randomUUID(),
          name: 'Manager',
          email: 'manager@test.local',
        },
        {
          name: `No Access ${randomUUID().slice(0, 8)}`,
          city: 'Dubai',
          industry: 'Dental',
          firstUser: { email: `new-${randomUUID().slice(0, 8)}@test.local` },
        },
        { appUrl: 'http://localhost:3000' },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('a client database role cannot rewrite lead owner or is_test', () => {
  let w: World;

  beforeAll(async () => {
    w = await seedWorld();
  });
  afterAll(async () => {
    await getPool().end();
  });

  it('UPDATE of owner_id and is_test changes no row', async () => {
    const updated = await withTenant({ userId: w.clientA, role: 'client' }, (tx) =>
      tx
        .update(leads)
        .set({ ownerId: w.manager, isTest: true })
        .where(eq(leads.id, w.a.leadId))
        .returning({ id: leads.id }),
    );
    expect(updated).toEqual([]);
    const [row] = await withTenant({ userId: w.manager, role: 'manager' }, (tx) =>
      tx
        .select({ ownerId: s.leads.ownerId, isTest: s.leads.isTest })
        .from(s.leads)
        .where(eq(s.leads.id, w.a.leadId)),
    );
    expect(row).toMatchObject({ ownerId: null, isTest: false });
  });
});
