import { and, eq } from 'drizzle-orm';
import type { PushPrefs, RegisterDeviceRequest } from '../../contracts/push.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { deviceTokens, pushPrefs } from './schema.ts';

// A person registers and removes only their OWN phones: the user id always comes from the session, never from the
// request. A token already on another account moves to this one (the phone changed hands), so a push never reaches
// the previous owner. These are device and preference state, not business changes, so they write no audit row.
export async function registerDevice(
  session: Pick<ResolvedSession, 'userId'>,
  input: RegisterDeviceRequest,
  now: Date = new Date(),
): Promise<void> {
  await withSystem(null, async (tx) => {
    await tx
      .insert(deviceTokens)
      .values({
        userId: session.userId,
        token: input.token,
        platform: input.platform,
        lastSeenAt: now,
      })
      .onConflictDoUpdate({
        target: deviceTokens.token,
        set: { userId: session.userId, platform: input.platform, lastSeenAt: now },
      });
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
