import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { ensureSuperAdmin } from '../../../tests/helpers/db.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import type { Role } from '../../contracts/common.ts';
import { closePool } from '../../db/index.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { auditLog } from '../audit/schema.ts';
import { userTourState } from './schema.ts';
import { listTours, resetTour, saveTour } from './service.ts';

const welcome = { version: 1, status: 'in_progress' as const, stepIndex: 0 };

function asSession(id: string, role: Role, email = 'a@test.local'): ResolvedSession {
  return {
    userId: id,
    role,
    projectIds: [],
    locale: 'en',
    stage: 'active',
    sessionId: id,
    name: 'Test User',
    email,
  };
}

describe('tour progress', () => {
  afterAll(() => closePool());

  it('a new user has no row; a save creates it and a later save moves the step', async () => {
    const user = await seedUser({ role: 'manager' });
    const session = asSession(user.id, 'manager', user.email);
    expect(await listTours(session)).toEqual({ tours: [] });

    const created = await saveTour(session, 'welcome', welcome);
    expect(created).toEqual({ tourId: 'welcome', ...welcome });

    const moved = await saveTour(session, 'welcome', { ...welcome, stepIndex: 3 });
    expect(moved.stepIndex).toBe(3);
    expect(await listTours(session)).toEqual({ tours: [moved] });

    const done = await saveTour(session, 'welcome', {
      version: 1,
      status: 'completed',
      stepIndex: 7,
    });
    expect(done.status).toBe('completed');
    // A stale step from another tab does not reopen a finished tour. Step 0 does: that is a replay.
    const stale = await saveTour(session, 'welcome', { ...welcome, stepIndex: 2 });
    expect(stale.status).toBe('completed');
    const replay = await saveTour(session, 'welcome', welcome);
    expect(replay).toEqual({ tourId: 'welcome', ...welcome });
  });

  it('rejects an unknown tour and a step past that role’s catalogue', async () => {
    const user = await seedUser({ role: 'client' });
    const session = asSession(user.id, 'client', user.email);
    await expect(saveTour(session, 'nope', welcome)).rejects.toMatchObject({
      code: 'tour_unknown',
      status: 400,
    });
    await expect(saveTour(session, 'welcome', { ...welcome, stepIndex: 7 })).rejects.toBeInstanceOf(
      AppError,
    );
    await expect(saveTour(session, 'welcome', { ...welcome, version: 2 })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('one user cannot read or write another user’s row', async () => {
    const a = await seedUser({ role: 'manager' });
    const b = await seedUser({ role: 'manager' });
    await saveTour(asSession(a.id, 'manager', a.email), 'welcome', welcome);

    const seen = await withTenant({ userId: b.id, role: 'manager' }, (tx) =>
      tx.select().from(userTourState),
    );
    expect(seen).toEqual([]);

    const written = await withTenant({ userId: b.id, role: 'manager' }, (tx) =>
      tx
        .update(userTourState)
        .set({ stepIndex: 4 })
        .where(eq(userTourState.userId, a.id))
        .returning(),
    );
    expect(written).toEqual([]);

    const own = await listTours(asSession(a.id, 'manager', a.email));
    expect(own.tours[0]?.stepIndex).toBe(0);
    expect(await listTours(asSession(b.id, 'manager', b.email))).toEqual({ tours: [] });
  });

  it('a super admin reset removes the row and writes one audit row', async () => {
    const ownerId = await ensureSuperAdmin();
    const target = await seedUser({ role: 'manager' });
    await saveTour(asSession(target.id, 'manager', target.email), 'welcome', {
      version: 1,
      status: 'skipped',
      stepIndex: 0,
    });

    const res = await resetTour(asSession(ownerId, 'super_admin'), target.id, 'welcome');
    expect(res).toEqual({ ok: true });
    expect(await listTours(asSession(target.id, 'manager', target.email))).toEqual({ tours: [] });
    await expect(
      resetTour(asSession(ownerId, 'super_admin'), target.id, 'nope'),
    ).rejects.toMatchObject({
      code: 'tour_unknown',
    });

    // A system read only sees a project-scoped audit row. The super admin policy sees this one.
    const rows = await withTenant({ userId: ownerId, role: 'super_admin' }, (tx) =>
      tx
        .select({ action: auditLog.action, entityId: auditLog.entityId })
        .from(auditLog)
        .where(eq(auditLog.action, 'tour.reset')),
    );
    expect(rows).toContainEqual({ action: 'tour.reset', entityId: target.id });
  });
});
