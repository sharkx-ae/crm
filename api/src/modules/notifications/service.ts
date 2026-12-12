import { and, eq, inArray } from 'drizzle-orm';
import type { Role } from '../../contracts/common.ts';
import { type NotifyInput, notifyInput } from '../../contracts/functions.ts';
import { emitChange, type Tx, withSystem } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { users } from '../auth/schema.ts';
import { leads } from '../leads/schema.ts';
import { notifications } from './schema.ts';

// notify() (CONTRACTS §4, owner John): one in-app notification row per recipient, plus one change-feed row so open
// screens refresh. Recipients are explicit `userIds`, or one/more roles: `manager` = every active manager,
// `super_admin` = the super admin, `client` = the active client users of this client. The bell (F14b) and reminders
// (F8b) read them. `email` is accepted for the contract; sending the email copy arrives with the alert kinds (F14).

export type NotifyTxInput = NotifyInput & { roles?: Role[] };

async function recipients(
  tx: Tx,
  input: NotifyTxInput,
): Promise<{ ids: string[]; verified: boolean }> {
  if (input.userIds) return { ids: [...new Set(input.userIds)], verified: false };
  const roles =
    input.roles && input.roles.length > 0
      ? [...new Set(input.roles)]
      : input.role
        ? [input.role]
        : [];
  const out = new Set<string>();
  if (roles.includes('client')) {
    const rows = await tx
      .select({ id: users.id })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(
        and(
          eq(projectMembers.projectId, input.projectId),
          eq(users.role, 'client'),
          eq(users.status, 'active'),
        ),
      );
    for (const r of rows) out.add(r.id);
  }
  const staffRoles = roles.filter((r): r is 'super_admin' | 'manager' => r !== 'client');
  if (staffRoles.length > 0) {
    const rows = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.role, staffRoles), eq(users.status, 'active')));
    for (const r of rows) out.add(r.id);
  }
  return { ids: [...out], verified: true };
}

/** Inside the caller's transaction (scoped to `input.projectId`). Returns how many rows were written. */
export async function notifyTx(tx: Tx, raw: NotifyTxInput): Promise<number> {
  const roles = raw.roles;
  const input: NotifyTxInput =
    roles && roles.length > 0
      ? { ...notifyInput.parse({ ...raw, role: roles[0] }), roles }
      : notifyInput.parse(raw);
  const { ids, verified } = await recipients(tx, input);
  if (ids.length === 0) return 0;
  // A user id that does not exist (stale list) is skipped instead of failing the whole batch.
  const knownIds = verified
    ? ids
    : (await tx.select({ id: users.id }).from(users).where(inArray(users.id, ids))).map(
        (u) => u.id,
      );
  if (knownIds.length === 0) return 0;
  await tx.insert(notifications).values(
    knownIds.map((userId) => ({
      projectId: input.projectId,
      userId,
      kind: input.kind,
      refId: input.refId,
    })),
  );
  await emitChange(tx, 'notification', input.projectId, input.refId);
  return knownIds.length;
}

/** Rule action "notify". One bell for the lead's active manager, kind `rule`, no email. */
export async function notifyLeadOwnerTx(
  tx: Tx,
  input: { projectId: string; leadId: string; fromRule: true },
): Promise<number> {
  const [lead] = await tx
    .select({ ownerId: leads.ownerId })
    .from(leads)
    .where(
      and(
        eq(leads.id, input.leadId),
        eq(leads.projectId, input.projectId),
        eq(leads.isTest, false),
      ),
    );
  if (!lead?.ownerId) return 0;
  const [manager] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, lead.ownerId), eq(users.role, 'manager'), eq(users.status, 'active')));
  if (!manager) return 0;
  return notifyTx(tx, {
    projectId: input.projectId,
    userIds: [manager.id],
    kind: 'rule',
    refId: input.leadId,
    email: false,
  });
}

export function notify(input: NotifyInput): Promise<number> {
  return withSystem(input.projectId, (tx) => notifyTx(tx, input));
}
