import { and, asc, eq, exists } from 'drizzle-orm';
import type { ActiveSessionResponse } from '../../contracts/auth.ts';
import { AppError } from '../../lib/errors/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from './actor.ts';
import { users } from './schema.ts';
import { getMe } from './service.ts';
import { createSession, resolveSession } from './sessions.ts';

// DEVELOPMENT ONLY. A session for a seeded user without a password or a code, so the phone app can be looked at before
// real accounts exist. The route that calls this is registered only when MOBILE_DEV_LOGIN=true, and the api refuses to
// start with that flag outside APP_ENV=local (lib/env.ts). The session is an ordinary one: same expiry, same revoke,
// same can() checks, same audit row (marked via: dev_login).
export type DevLoginAs = 'client' | 'staff';

export async function devLogin(
  as: DevLoginAs,
  now: Date = new Date(),
): Promise<ActiveSessionResponse> {
  const out = await withSystem(null, async (tx) => {
    const [user] =
      as === 'client'
        ? await tx
            .select()
            .from(users)
            .where(
              and(
                eq(users.role, 'client'),
                eq(users.status, 'active'),
                exists(
                  tx
                    .select({ one: projectMembers.userId })
                    .from(projectMembers)
                    .where(eq(projectMembers.userId, users.id)),
                ),
              ),
            )
            .orderBy(asc(users.createdAt), asc(users.id))
            .limit(1)
        : await tx
            .select()
            .from(users)
            .where(and(eq(users.role, 'manager'), eq(users.status, 'active')))
            .orderBy(asc(users.createdAt), asc(users.id))
            .limit(1);
    if (!user) return null;
    const session = await createSession(tx, user.id, 'active', now);
    await audit(tx, {
      actor: actorOf({ userId: user.id, role: user.role }),
      action: 'auth.login',
      entity: 'user',
      entityId: user.id,
      meta: { stage: 'active', via: 'dev_login' },
    });
    return session;
  });
  // Nobody of that kind in this database: say so plainly, the developer has to seed one.
  if (!out) throw new AppError('NOT_FOUND');
  const resolved = await resolveSession(out.token, now);
  if (!resolved) throw new AppError('INTERNAL');
  return {
    stage: 'active',
    sessionToken: out.token,
    expiresAt: out.expiresAt.toISOString(),
    me: getMe(resolved),
  };
}
