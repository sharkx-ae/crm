import { and, eq, or, sql } from 'drizzle-orm';
import { okResponse } from '../../contracts/auth.ts';
import type { TourState } from '../../contracts/tour.ts';
import {
  isTourId,
  TOUR_STEP_COUNT,
  TOUR_VERSION,
  tourId,
  tourProgressInput,
  tourState,
} from '../../contracts/tour.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withSystem, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { users } from '../auth/schema.ts';
import { userTourState } from './schema.ts';

function toState(row: {
  tourId: string;
  version: number;
  status: TourState['status'];
  stepIndex: number;
}): TourState {
  return tourState.parse({
    tourId: row.tourId,
    version: row.version,
    status: row.status,
    stepIndex: row.stepIndex,
  });
}

/** The signed-in user's rows. An empty list means the tour has never started. */
export async function listTours(session: ResolvedSession): Promise<{ tours: TourState[] }> {
  const rows = await withTenant(session, (tx) =>
    tx.select().from(userTourState).where(eq(userTourState.userId, session.userId)),
  );
  return { tours: rows.flatMap((row) => (isTourId(row.tourId) ? [toState(row)] : [])) };
}

/**
 * Creates the row on first start and updates it after that. Idempotent. A finished row at this version
 * is not overwritten by a later step from another tab; a replay (in progress at step 0) is allowed.
 */
export async function saveTour(
  session: ResolvedSession,
  rawTourId: string,
  raw: unknown,
): Promise<TourState> {
  if (!isTourId(rawTourId)) throw new AppError('tour_unknown');
  const id = tourId.parse(rawTourId);
  const input = tourProgressInput.parse(raw);
  if (input.version !== TOUR_VERSION[id]) {
    throw new AppError('VALIDATION', {
      details: { issues: [{ path: 'version', code: 'custom' }] },
    });
  }
  if (input.stepIndex >= TOUR_STEP_COUNT[id][session.role]) {
    throw new AppError('VALIDATION', {
      details: { issues: [{ path: 'stepIndex', code: 'too_big' }] },
    });
  }

  return withTenant(session, async (tx) => {
    const [existing] = await tx
      .select()
      .from(userTourState)
      .where(and(eq(userTourState.userId, session.userId), eq(userTourState.tourId, id)));
    // A finished row at this version stays finished unless this write is a replay (in progress, step 0).
    // The predicate is on the UPDATE: a check-then-write loses to another tab that finishes first.
    const guardFinished =
      input.status === 'in_progress' && input.stepIndex !== 0
        ? or(
            eq(userTourState.status, 'in_progress'),
            sql`${userTourState.version} <> ${input.version}`,
          )
        : undefined;

    const now = new Date();
    const finishedAt = input.status === 'in_progress' ? null : now;
    const versionBump = existing !== undefined && existing.version !== input.version;
    const [row] = await tx
      .insert(userTourState)
      .values({
        userId: session.userId,
        tourId: id,
        version: input.version,
        status: input.status,
        stepIndex: input.stepIndex,
        startedAt: now,
        finishedAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userTourState.userId, userTourState.tourId],
        set: {
          version: input.version,
          status: input.status,
          stepIndex: input.stepIndex,
          finishedAt,
          updatedAt: now,
          ...(versionBump ? { startedAt: now } : {}),
        },
        ...(guardFinished ? { setWhere: guardFinished } : {}),
      })
      .returning();
    if (row) return toState(row);
    const [kept] = await tx
      .select()
      .from(userTourState)
      .where(and(eq(userTourState.userId, session.userId), eq(userTourState.tourId, id)));
    if (!kept) throw new AppError('INTERNAL');
    return toState(kept);
  });
}

/** Super admin only. Deletes the row so the tour offers itself again. One audit row, no PII. */
export async function resetTour(
  session: ResolvedSession,
  userId: string,
  rawTourId: string,
): Promise<{ ok: true }> {
  if (!isTourId(rawTourId)) throw new AppError('tour_unknown');
  const id = tourId.parse(rawTourId);
  await withSystem(null, async (tx) => {
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
    if (!user) throw new AppError('NOT_FOUND');
    await tx
      .delete(userTourState)
      .where(and(eq(userTourState.userId, userId), eq(userTourState.tourId, id)));
    await writeResetAudit(tx, session, userId, id);
  });
  return okResponse.parse({ ok: true });
}

async function writeResetAudit(
  tx: Tx,
  session: ResolvedSession,
  userId: string,
  id: string,
): Promise<void> {
  await audit(tx, {
    actor: actorOf(session),
    action: 'tour.reset',
    entity: 'user',
    entityId: userId,
    meta: { tourId: id },
  });
}
