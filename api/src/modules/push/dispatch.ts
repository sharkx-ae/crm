import { and, gt, inArray, isNull, lt } from 'drizzle-orm';
import type { PushPrefs } from '../../contracts/push.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { notifications } from '../notifications/schema.ts';
import { projects } from '../projects/schema.ts';
import { sendExpoPush, type Ticket } from './expo.ts';
import { buildPush, type NotificationKind, type PushMessage } from './payload.ts';
import { inQuietHours } from './quiet-hours.ts';
import { deviceTokens, pushPrefs } from './schema.ts';

// M4. One pass of the worker's cron job: every bell row of the last ten minutes that nobody has pushed yet becomes at
// most one push per phone of its recipient. A row is "handled" (pushed_at set) whatever happens to it, so nothing is sent
// twice and nothing piles up: muted people, people in quiet hours and people with no phone are skipped, not retried.
// The one exception is an outage at Expo: those rows stay for the next minute. Rows older than the window are never sent
// late (a push for something from an hour ago is noise). Bell rows are tenant rows, so they are read and closed one
// client project at a time, like every other cross-project job (conversion.sweep); devices and preferences belong to a
// person, not a project, and are read once.
export const PUSH_WINDOW_MS = 10 * 60 * 1000;
const PER_PROJECT = 200;
const MAX_ROWS = 1000;

export type DispatchResult = {
  handled: number;
  sent: number;
  skipped: number;
  removedTokens: number;
};
type Sender = (messages: PushMessage[]) => Promise<Ticket[]>;
type Row = {
  id: string;
  userId: string;
  projectId: string;
  kind: NotificationKind;
  refId: string | null;
};

export async function dispatchPush(
  opts: { now?: Date; send?: Sender } = {},
): Promise<DispatchResult> {
  const now = opts.now ?? new Date();
  const send: Sender = opts.send ?? ((m) => sendExpoPush(m));
  const since = new Date(now.getTime() - PUSH_WINDOW_MS);

  const projectIds = (
    await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects))
  ).map((p) => p.id);

  // 1. the open rows, per client project
  const rows: Row[] = [];
  for (const projectId of projectIds) {
    if (rows.length >= MAX_ROWS) break;
    const found = await withSystem(projectId, (tx) =>
      tx
        .select({
          id: notifications.id,
          userId: notifications.userId,
          projectId: notifications.projectId,
          kind: notifications.kind,
          refId: notifications.refId,
        })
        .from(notifications)
        .where(and(isNull(notifications.pushedAt), gt(notifications.createdAt, since)))
        .limit(PER_PROJECT),
    );
    rows.push(...found);
  }

  // 2. what their recipients want, and where they can be reached (person-level, not tenant rows)
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const [devices, prefs] =
    userIds.length === 0
      ? [[], []]
      : await withSystem(null, (tx) =>
          Promise.all([
            tx.select().from(deviceTokens).where(inArray(deviceTokens.userId, userIds)),
            tx.select().from(pushPrefs).where(inArray(pushPrefs.userId, userIds)),
          ]),
        );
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
    if (tokens.length === 0 || p?.muted || (p && inQuietHours(p, now))) {
      skipped += 1;
      continue;
    }
    for (const token of tokens) {
      messagesOfRow.set(r.id, [...(messagesOfRow.get(r.id) ?? []), messages.length]);
      messages.push(buildPush(token, r));
    }
  }
  const tickets = messages.length > 0 ? await send(messages) : [];

  const dead = new Set<string>();
  tickets.forEach((t, i) => {
    const token = messages[i]?.to;
    if (token && t.status === 'error' && t.error === 'DeviceNotRegistered') dead.add(token);
  });
  // An outage at Expo: the row stays unpushed and the next minute tries again, inside the window. Only a row that no
  // phone received is retried: if one of its phones got the push, trying again would send that phone a second one.
  const retry = new Set<string>();
  for (const [rowId, idxs] of messagesOfRow) {
    const of = (i: number) => tickets[i] as { status: string; error?: string | null } | undefined;
    if (idxs.some((i) => of(i)?.error === 'network') && !idxs.some((i) => of(i)?.status === 'ok')) {
      retry.add(rowId);
    }
  }

  // 4. close what is done, per client project
  const closing = rows.filter((r) => !retry.has(r.id));
  const byProject = new Map<string, string[]>();
  for (const r of closing)
    byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r.id]);
  for (const [projectId, ids] of byProject) {
    await withSystem(projectId, (tx) =>
      tx.update(notifications).set({ pushedAt: now }).where(inArray(notifications.id, ids)),
    );
  }
  if (dead.size > 0) {
    await withSystem(null, (tx) =>
      tx.delete(deviceTokens).where(inArray(deviceTokens.token, [...dead])),
    );
  }

  // 5. rows that fell out of the window are closed unsent, so the "unpushed" index stays small
  for (const projectId of projectIds) {
    await withSystem(projectId, (tx) =>
      tx
        .update(notifications)
        .set({ pushedAt: now })
        .where(and(isNull(notifications.pushedAt), lt(notifications.createdAt, since))),
    );
  }

  return {
    handled: closing.length,
    sent: tickets.filter((t) => t.status === 'ok').length,
    skipped,
    removedTokens: dead.size,
  };
}
