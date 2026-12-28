import { and, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';
import type { PushPrefs } from '../../contracts/push.ts';
import { reportError } from '../../lib/errors/index.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { sessions, users } from '../auth/schema.ts';
import { notifications } from '../notifications/schema.ts';
import { projects } from '../projects/schema.ts';
import { type OnRefused, sendExpoPush, type Ticket, UNCERTAIN } from './expo.ts';
import { buildPush, type NotificationKind, type PushMessage } from './payload.ts';
import { inQuietHours } from './quiet-hours.ts';
import { deviceTokens, pushPrefs } from './schema.ts';

// M4. One pass of the worker's cron job: every bell row of the last ten minutes that nobody has pushed yet becomes at
// most one push per phone of its recipient. A row is claimed (pushed_at set) BEFORE anything is sent, with `for update
// skip locked`, so two workers at once (a deploy) never take the same row (M22-06). That is at-most-once: if the process
// dies between the claim and Expo's answer, the pushes of the claimed rows are lost (the bell rows stay, unread, in the
// app). Muted people, people in quiet hours and people with no phone stay claimed: skipped, not retried. Only when Expo
// could not be reached, or said there were too many messages, is the claim given back, for the next minute. Rows older
// than the window are never sent late (a push for something from an hour ago is noise). Bell rows are tenant rows, so
// they are read and closed one client project at a time, like every other cross-project job (conversion.sweep); devices
// and preferences belong to a person, not a project, and are read once. No lock is held while Expo is asked.
//
// The job runs every minute, also while push is off, so it is built to cost almost nothing then (M22-09): with no phone
// registered anywhere it does one small read and stops, and with phones it opens one transaction per client project (the
// open rows and the first batch of old rows are one round). Old rows that fell out of the window are closed in batches
// (M22-10), so the first run after a release cannot hit the database's statement time limit; what is left is closed by
// the next runs. Rows stay open while push is off, and are closed (never sent) the first minute a phone exists.
export const PUSH_WINDOW_MS = 10 * 60 * 1000;
/** The most open rows one run takes from one client project, and from all of them together. */
const PER_PROJECT = 200;
const MAX_ROWS = 1000;
/** Old rows closed in one statement, and the most statements per client project in one run. */
export const CLOSE_BATCH = 5000;
export const CLOSE_MAX_BATCHES = 10;

export type DispatchResult = {
  handled: number;
  sent: number;
  skipped: number;
  removedTokens: number;
};
type Sender = (messages: PushMessage[], onRefused: OnRefused) => Promise<Ticket[]>;
/** Worth another try inside the window: Expo could not be reached, or said there were too many messages. */
const RETRY = new Set(['network', 'MessageRateExceeded']);
type Row = {
  id: string;
  userId: string;
  projectId: string;
  kind: NotificationKind;
  refId: string | null;
};
/** A claimed row, and whether its recipient belongs to the row's client project. */
type Claimed = Row & { member: boolean };

/** Takes up to `limit` open rows of this client project, oldest first; rows another run holds are passed over. */
async function claim(
  tx: Tx,
  projectId: string,
  since: Date,
  now: Date,
  limit: number,
): Promise<Claimed[]> {
  const open = await tx
    .select({
      id: notifications.id,
      userId: notifications.userId,
      projectId: notifications.projectId,
      kind: notifications.kind,
      refId: notifications.refId,
    })
    .from(notifications)
    .where(and(isNull(notifications.pushedAt), gt(notifications.createdAt, since)))
    .orderBy(notifications.createdAt)
    .limit(limit)
    .for('update', { skipLocked: true });
  if (open.length === 0) return [];
  await tx
    .update(notifications)
    .set({ pushedAt: now })
    .where(
      inArray(
        notifications.id,
        open.map((r) => r.id),
      ),
    );
  // Who of them is still in this client project (M22-08): a client user can have been removed since the row was made.
  const members = await tx
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        inArray(
          projectMembers.userId,
          open.map((r) => r.userId),
        ),
      ),
    );
  const inProject = new Set(members.map((m) => m.userId));
  return open.map((r) => ({ ...r, member: inProject.has(r.userId) }));
}

/** Gives claimed rows back (nothing reached a phone), so the next run takes them again. */
async function release(rows: Row[]): Promise<void> {
  const byProject = new Map<string, string[]>();
  for (const r of rows) byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r.id]);
  for (const [projectId, ids] of byProject) {
    await withSystem(projectId, (tx) =>
      tx.update(notifications).set({ pushedAt: null }).where(inArray(notifications.id, ids)),
    );
  }
}

/**
 * Closes up to `batch` rows older than the window, unsent. Returns how many it closed. Rows someone else holds (another
 * worker, a person marking all as read) are left for the next run: waiting for them would hold this project's claim open.
 */
async function closeOld(tx: Tx, since: Date, now: Date, batch: number): Promise<number> {
  const stale = tx.$with('stale').as(
    tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(isNull(notifications.pushedAt), lt(notifications.createdAt, since)))
      .limit(batch)
      .for('update', { skipLocked: true }),
  );
  const done = await tx
    .with(stale)
    .update(notifications)
    .set({ pushedAt: now })
    .where(inArray(notifications.id, tx.select({ id: stale.id }).from(stale)))
    .returning({ id: notifications.id });
  return done.length;
}

export async function dispatchPush(
  opts: {
    now?: Date;
    send?: Sender;
    closeBatch?: number;
    maxBatches?: number;
    perProject?: number;
    maxRows?: number;
  } = {},
): Promise<DispatchResult> {
  const now = opts.now ?? new Date();
  const send: Sender =
    opts.send ?? ((m, onRefused) => sendExpoPush(m, undefined, undefined, onRefused));
  const since = new Date(now.getTime() - PUSH_WINDOW_MS);
  const closeBatch = opts.closeBatch ?? CLOSE_BATCH;
  const maxBatches = opts.maxBatches ?? CLOSE_MAX_BATCHES;
  const perProject = opts.perProject ?? PER_PROJECT;
  const maxRows = opts.maxRows ?? MAX_ROWS;

  // Nobody to push to (push is off, or nobody has signed in on a phone): nothing to read, send or close per project.
  const anyPhone = await withSystem(null, (tx) =>
    tx.select({ id: deviceTokens.id }).from(deviceTokens).limit(1),
  );
  if (anyPhone.length === 0) return { handled: 0, sent: 0, skipped: 0, removedTokens: 0 };

  const all = (
    await withSystem(null, (tx) =>
      tx.select({ id: projects.id }).from(projects).orderBy(projects.id),
    )
  ).map((p) => p.id);
  // A run is bounded, and no client project may use it up: each first gets an equal share, what is left goes to those
  // that have more. Every minute starts at the next project, for when there are more projects than rows in a run.
  const start = all.length > 0 ? Math.floor(now.getTime() / 60_000) % all.length : 0;
  const projectIds = [...all.slice(start), ...all.slice(0, start)];
  const share = Math.min(perProject, Math.max(1, Math.floor(maxRows / (all.length || 1))));

  // 1. claim the open rows, per client project. 2. read what their recipients want and where they can be reached.
  // Nothing has been sent yet, so a failure in either gives the claimed rows back.
  const rows: Claimed[] = [];
  const { people, devices, prefs } = await (async () => {
    const more: string[] = [];
    for (const projectId of projectIds) {
      // Also when the run is full: the old rows of every project are still closed.
      const limit = Math.min(share, maxRows - rows.length);
      const round = await withSystem(projectId, async (tx) => {
        const taken = limit > 0 ? await claim(tx, projectId, since, now, limit) : [];
        // Rows that fell out of the window are closed unsent, so the "unpushed" index stays small (first batch here).
        return { taken, closed: await closeOld(tx, since, now, closeBatch) };
      });
      rows.push(...round.taken);
      if (round.taken.length === share) more.push(projectId);
      // A full batch means there may be more: a few more batches now, the rest on the next runs.
      let closed = round.closed;
      for (let i = 1; i < maxBatches && closed >= closeBatch; i++) {
        closed = await withSystem(projectId, (tx) => closeOld(tx, since, now, closeBatch));
      }
    }
    for (const projectId of more) {
      const limit = Math.min(perProject - share, maxRows - rows.length);
      if (limit <= 0) break;
      rows.push(...(await withSystem(projectId, (tx) => claim(tx, projectId, since, now, limit))));
    }

    // Devices and preferences belong to a person, not to a client project.
    const userIds = [...new Set(rows.map((r) => r.userId))];
    if (userIds.length === 0) return { people: [], devices: [], prefs: [] };
    return withSystem(null, async (tx) => ({
      people: await tx
        .select({ id: users.id, role: users.role, status: users.status })
        .from(users)
        .where(inArray(users.id, userIds)),
      // Only phones whose session still stands (M22-08): sign-out deletes the session and the phone with it, but one
      // that has run out stays in the table until the night's clean-up. No session on the row: registered before the
      // column, kept until that phone starts the app again.
      devices: await tx
        .select({ userId: deviceTokens.userId, token: deviceTokens.token })
        .from(deviceTokens)
        .leftJoin(sessions, eq(sessions.id, deviceTokens.sessionId))
        .where(
          and(
            inArray(deviceTokens.userId, userIds),
            or(
              isNull(deviceTokens.sessionId),
              and(
                eq(sessions.stage, 'active'),
                gt(sessions.expiresAt, now),
                gt(sessions.idleExpiresAt, now),
              ),
            ),
          ),
        ),
      prefs: await tx.select().from(pushPrefs).where(inArray(pushPrefs.userId, userIds)),
    }));
  })().catch(async (err: unknown) => {
    await release(rows).catch(() => undefined); // the first failure is the one to report
    throw err;
  });
  const personOf = new Map(people.map((p) => [p.id, p]));
  const prefsOf = new Map<string, PushPrefs>(
    prefs.map((p) => [
      p.userId,
      { muted: p.muted, quietStart: p.quietStart, quietEnd: p.quietEnd, timezone: p.timezone },
    ]),
  );
  const tokensOf = new Map<string, string[]>();
  for (const d of devices) tokensOf.set(d.userId, [...(tokensOf.get(d.userId) ?? []), d.token]);

  // 3. decide, then send
  const messages: PushMessage[] = [];
  const messagesOfRow = new Map<string, number[]>();
  let skipped = 0;
  for (const r of rows) {
    const p = prefsOf.get(r.userId);
    const tokens = tokensOf.get(r.userId) ?? [];
    // A disabled person gets nothing, and a client user only about a client project they are still in (M22-08). Staff
    // see every project.
    const who = personOf.get(r.userId);
    const allowed = who?.status === 'active' && (who.role !== 'client' || r.member);
    if (!allowed || tokens.length === 0 || p?.muted || (p && inQuietHours(p, now))) {
      skipped += 1;
      continue;
    }
    for (const token of tokens) {
      messagesOfRow.set(r.id, [...(messagesOfRow.get(r.id) ?? []), messages.length]);
      messages.push(buildPush(token, r));
    }
  }
  const refused = new Map<string, number>();
  const tickets =
    messages.length > 0
      ? await send(messages, (code, n) => refused.set(code, (refused.get(code) ?? 0) + n))
      : [];

  const dead = new Set<string>();
  tickets.forEach((t, i) => {
    const token = messages[i]?.to;
    if (token && t.status === 'error' && t.error === 'DeviceNotRegistered') dead.add(token);
  });
  // Expo could not be reached, or too many messages: the claim is given back and the next minute tries again, inside the
  // window. Only a row that no phone received is retried, and none that a phone may have received: trying again would
  // send that phone a second one.
  const retry = new Set<string>();
  for (const [rowId, idxs] of messagesOfRow) {
    const of = idxs.map((i) => tickets[i]);
    const again = of.some((t) => t?.status === 'error' && RETRY.has(t.error ?? ''));
    const mayHaveArrived = of.some(
      (t) => t?.status === 'ok' || (t?.status === 'error' && t.error === UNCERTAIN),
    );
    if (again && !mayHaveArrived) retry.add(rowId);
  }
  await release(rows.filter((r) => retry.has(r.id)));
  // Without this, wrong credentials lose every push and nobody knows (M22-07). One row per code and run; the alert
  // mail is limited per code like every other alert.
  for (const [code, n] of refused) {
    await reportError({
      source: 'job',
      fingerprint: `job:push.dispatch:${code}`,
      message: `push not accepted by Expo: ${code} (messages: ${n})`,
    });
  }
  if (dead.size > 0) {
    await withSystem(null, (tx) =>
      tx.delete(deviceTokens).where(inArray(deviceTokens.token, [...dead])),
    );
  }

  return {
    handled: rows.length - retry.size,
    sent: tickets.filter((t) => t.status === 'ok').length,
    skipped,
    removedTokens: dead.size,
  };
}
