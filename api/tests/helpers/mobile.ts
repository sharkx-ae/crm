import type { FastifyInstance } from 'fastify';
import { getPool } from '../../src/db/index.ts';
import { setEmailTransport } from '../../src/lib/email/index.ts';
import { seedWorld, type World } from './db.ts';
import { buildTestApp, freshIp, seedUser, signIn, signInSuperAdmin } from './http.ts';

export type PhoneRole = 'superAdmin' | 'manager' | 'client' | 'otherClient';

/**
 * The api as the phone sees it, with the four people every M13 to M19 route is tested as: the super admin, a manager, a
 * client user of project A and a client user of project B.
 */
export async function buildPhone() {
  const { app, mail } = await buildTestApp();
  const world: World = await seedWorld();
  const tokenOf = async (user: Promise<{ email: string }>) =>
    (await signIn(app, mail, (await user).email)).token;
  const tokens: Record<PhoneRole, string> = {
    superAdmin: (await signInSuperAdmin(app, mail)).token,
    manager: await tokenOf(seedUser({ role: 'manager' })),
    client: await tokenOf(seedUser({ role: 'client', projectId: world.a.projectId })),
    otherClient: await tokenOf(seedUser({ role: 'client', projectId: world.b.projectId })),
  };
  return { app, mail, world, tokens, as: caller(app, tokens), close: () => close(app) };
}

const caller =
  (app: FastifyInstance, tokens: Record<PhoneRole, string>) =>
  (
    role: PhoneRole,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ) =>
    app.inject({
      method,
      url: `/m/v1${path}`,
      payload: body as object | undefined,
      headers: { authorization: `Bearer ${tokens[role]}` },
      remoteAddress: freshIp(),
    });

async function close(app: FastifyInstance) {
  await app.close();
  setEmailTransport(undefined);
  await getPool().end();
}
