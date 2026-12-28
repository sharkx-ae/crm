import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { PushPrefs, RegisterDeviceRequest } from '../../contracts/push.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { sessions, users } from '../auth/schema.ts';
import { deviceTokens, pushPrefs } from './schema.ts';

/**
 * The most phones one person can be pushed to (M22-12): one bell row makes one message per phone. Five is a phone and a
 * tablet with room for replaced or reinstalled ones, whose old registrations stay until Expo calls them dead. Past it
 * the phone that registered longest ago goes (a phone in use registers again at every launch).
 */
export const MAX_DEVICES = 5;

// A person registers and removes only their OWN phones: the user id always comes from the session, never from the
// request. A token already on another account moves to this one (the phone changed hands), so a push never reaches
// the previous owner. These are device and preference state, not business changes, so they write no audit row.
export async function registerDevice(
  // The phone belongs to the session that registered it, so it stops being pushed to when that session ends (M22-08).
  session: Pick<ResolvedSession, 'userId' | 'sessionId'>,
  input: RegisterDeviceRequest,
  now: Date = new Date(),
): Promise<void> {
  const { sessionId } = session;
  await withSystem(null, async (tx) => {
    // The person first, as deleting a person does (person, then their sessions and phones): the new phone's link to the
    // person needs this row anyway, and asking for it with the session already held was a deadlock.
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, session.userId))
      .for('key share');
    // Then the session, before any phone: a sign-out in the same moment either waits and then takes this phone
    // with it, or was first, and then this is the 401 any call after a sign-out gets. The same order as a sign-out
    // (session, then its phones), so the two cannot block each other.
    const [held] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .for('key share');
    if (!held) throw new AppError('UNAUTHENTICATED');
    // One registration of a person at a time, or two at once would both see room and leave one phone too many.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`push-devices:${session.userId}`}, 0))`,
    );
    await tx
      .insert(deviceTokens)
      .values({
        userId: session.userId,
        sessionId,
        token: input.token,
        platform: input.platform,
        lastSeenAt: now,
      })
      .onConflictDoUpdate({
        target: deviceTokens.token,
        set: { userId: session.userId, sessionId, platform: input.platform, lastSeenAt: now },
      });
    const over = tx
      .select({ id: deviceTokens.id })
      .from(deviceTokens)
      .where(eq(deviceTokens.userId, session.userId))
      .orderBy(desc(deviceTokens.lastSeenAt), desc(deviceTokens.createdAt))
      .offset(MAX_DEVICES);
    await tx.delete(deviceTokens).where(inArray(deviceTokens.id, over));
  });
}

/** Sign-out and "turn notifications off". Removing a token that is not yours, or not there, does nothing. */
export async function removeDevice(
  session: Pick<ResolvedSession, 'userId'>,
  token: string,
): Promise<void> {
  await withSystem(null, async (tx) => {
    await tx
      .delete(deviceTokens)
      .where(and(eq(deviceTokens.token, token), eq(deviceTokens.userId, session.userId)));
  });
}

export const DEFAULT_PREFS: PushPrefs = {
  muted: false,
  quietStart: null,
  quietEnd: null,
  timezone: 'UTC',
};

export async function getPrefs(session: Pick<ResolvedSession, 'userId'>): Promise<PushPrefs> {
  return withSystem(null, async (tx) => {
    const [row] = await tx.select().from(pushPrefs).where(eq(pushPrefs.userId, session.userId));
    return row
      ? {
          muted: row.muted,
          quietStart: row.quietStart,
          quietEnd: row.quietEnd,
          timezone: row.timezone,
        }
      : DEFAULT_PREFS;
  });
}

export async function savePrefs(
  session: Pick<ResolvedSession, 'userId'>,
  prefs: PushPrefs,
  now: Date = new Date(),
): Promise<PushPrefs> {
  await withSystem(null, async (tx) => {
    await tx
      .insert(pushPrefs)
      .values({ userId: session.userId, ...prefs, updatedAt: now })
      .onConflictDoUpdate({ target: pushPrefs.userId, set: { ...prefs, updatedAt: now } });
  });
  return prefs;
}
