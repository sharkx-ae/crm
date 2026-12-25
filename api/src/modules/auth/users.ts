import { and, eq, inArray, isNull } from 'drizzle-orm';
import type {
  InviteInfoResponse,
  InviteRequest,
  ListUsersQuery,
  PendingSessionResponse,
  UserSummary,
} from '../../contracts/auth.ts';
import type { Role, UserStatus } from '../../contracts/common.ts';
import { type Action, can } from '../../contracts/session.ts';
import { sendEmail } from '../../lib/email/index.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { appLink } from '../../lib/links.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { audit } from '../audit/index.ts';
import { projects } from '../projects/schema.ts';
import { actorOf, maskEmail } from './actor.ts';
import { revokeAllDevices } from './devices.ts';
import { hashNewPassword } from './password.ts';
import { authTokens, users } from './schema.ts';
import { allowPasswordSet } from './service.ts';
import { createSession, revokeAllSessions } from './sessions.ts';
import {
  CODE_TTL_MS,
  consumeToken,
  INVITE_TTL_MS,
  issueCode,
  issueToken,
  lockInvite,
  peekToken,
  revokeLiveTokens,
} from './tokens.ts';

// F1c S4 (plan §6.2, §6.5). A role is fixed by the invite and never changes. Every function re-checks can():
// the route does too, but F2b calls inviteUserTx from its own transaction.

type UserRow = typeof users.$inferSelect;

/** `inviteExpiresAt` is the open invite link's end; it only means something while the person is still invited. */
const summary = (
  u: UserRow,
  projectId: string | null,
  inviteExpiresAt: Date | null = null,
): UserSummary => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  projectId,
  createdAt: u.createdAt.toISOString(),
  inviteExpiresAt: u.status === 'invited' ? (inviteExpiresAt?.toISOString() ?? null) : null,
});

/** Which action an invite or a status change needs. Clients are never allowed: both actions are staff-only. */
const actionFor = (role: Role, projectId: string | null): { action: Action; projectId?: string } =>
  role === 'client' && projectId
    ? { action: 'clientuser.manage', projectId }
    : { action: 'user.manage' };

function assertCan(session: ResolvedSession, want: { action: Action; projectId?: string }): void {
  if (can(session, want.action, want.projectId)) return;
  const foreign =
    session.role === 'client' &&
    want.projectId !== undefined &&
    !session.projectIds.includes(want.projectId);
  throw new AppError(foreign ? 'NOT_FOUND' : 'FORBIDDEN');
}

const inviteLink = (appUrl: string, locale: string, token: string) =>
  appLink(appUrl, locale, `/accept-invite/${token}`);

/**
 * The invite itself, inside the caller's transaction (a system transaction scoped to the project for a client
 * invite, to nothing for a manager). Returns `deliver`: call it AFTER the transaction commits, so a rollback
 * never sends an email.
 */
export async function inviteUserTx(
  tx: Tx,
  session: ResolvedSession,
  input: InviteRequest,
  o: { appUrl: string; now?: Date },
): Promise<{ user: UserSummary; deliver: () => Promise<void> }> {
  const now = o.now ?? new Date();
  const projectId = input.kind === 'client' ? input.projectId : null;
  assertCan(session, actionFor(input.kind === 'client' ? 'client' : 'manager', projectId));
  // Rate limits are charged by `chargeInviteLimits` *before* the caller's transaction opens, so this
  // function never nests a second pool connection while holding `tx`.

  let projectName: string | null = null;
  if (projectId) {
    const [p] = await tx
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!p) throw new AppError('NOT_FOUND');
    projectName = p.name;
  }

  const role: Role = input.kind === 'client' ? 'client' : 'manager';
  const [existing] = await tx.select().from(users).where(eq(users.email, input.email));

  let user: UserRow;
  let reissued = false;
  if (existing) {
    // An account that is active or disabled is never touched. An invite that is still open is reissued only for
    // the same role and project, otherwise a lost email would strand the person and a changed role could sneak in.
    const [member] = await tx
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(eq(projectMembers.userId, existing.id));
    const same = existing.role === role && (member?.projectId ?? null) === projectId;
    if (existing.status !== 'invited' || !same) throw new AppError('CONFLICT');
    user = existing;
    reissued = true;
  } else {
    const [created] = await tx
      .insert(users)
      .values({
        email: input.email,
        name: input.name,
        role,
        status: 'invited',
        invitedBy: session.userId,
      })
      .returning();
    if (!created) throw new Error('user insert returned no row');
    user = created;
    if (projectId) await tx.insert(projectMembers).values({ projectId, userId: user.id });
  }

  return issueInviteTx(tx, session, user, {
    projectId,
    projectName,
    reissued,
    appUrl: o.appUrl,
    now,
  });
}

/** A fresh 72-hour link (any earlier one stops working), its audit row, and the email to send after commit. */
async function issueInviteTx(
  tx: Tx,
  session: ResolvedSession,
  user: UserRow,
  o: {
    projectId: string | null;
    projectName: string | null;
    reissued: boolean;
    appUrl: string;
    now: Date;
  },
): Promise<{ user: UserSummary; deliver: () => Promise<void> }> {
  const { projectId, projectName, reissued, now } = o;
  const token = await issueToken(tx, user.id, 'invite', INVITE_TTL_MS, now);
  await audit(tx, {
    actor: actorOf(session),
    action: 'user.invited',
    projectId,
    entity: 'user',
    entityId: user.id,
    meta: { role: user.role, projectId, reissued },
  });

  return {
    user: summary(user, projectId, new Date(now.getTime() + INVITE_TTL_MS)),
    deliver: () =>
      sendEmail({
        to: user.email,
        template: 'invite',
        locale: user.locale,
        data: {
          name: user.name,
          inviterName: session.name,
          projectName,
          link: inviteLink(o.appUrl, user.locale, token),
          expiresInHours: INVITE_TTL_MS / 3_600_000,
        },
      }),
  };
}

/**
 * Charges invite rate limits in their own short transaction. Call this before opening the
 * business transaction that will call `inviteUserTx` (avoids nested pool connections).
 */
export async function chargeInviteLimits(
  session: ResolvedSession,
  input: { email: string },
  now: Date = new Date(),
): Promise<void> {
  const limited = await withSystem(null, async (rtx) => {
    const actorLimit = await hit(
      rtx,
      rateKey('invite_actor', session.userId),
      rules.inviteActor,
      now,
    );
    if (!actorLimit.allowed) return actorLimit.retryAfterSec;
    const targetLimit = await hit(
      rtx,
      rateKey('invite_target', input.email),
      rules.inviteTarget,
      now,
    );
    if (!targetLimit.allowed) return targetLimit.retryAfterSec;
    return null;
  });
  if (limited !== null) {
    throw new AppError('RATE_LIMITED', { retryAfterSec: limited });
  }
}

export async function inviteUser(
  session: ResolvedSession,
  input: InviteRequest,
  o: { appUrl: string; now?: Date },
): Promise<UserSummary> {
  await chargeInviteLimits(session, input, o.now);
  const { user, deliver } = await withSystem(
    input.kind === 'client' ? input.projectId : null,
    (tx) => inviteUserTx(tx, session, input, o),
  );
  await deliver(); // after commit; a failed send is a 502 and inviting again reissues the link
  return user;
}

export async function listUsers(
  session: ResolvedSession,
  query: ListUsersQuery,
): Promise<UserSummary[]> {
  const projectId = query.kind === 'client' ? query.projectId : null;
  assertCan(session, actionFor(query.kind === 'client' ? 'client' : 'manager', projectId));

  // At most one row per person: `auth_tokens_one_live` allows a single open invite. An expired link is still "open".
  const openInvite = and(
    eq(authTokens.userId, users.id),
    eq(authTokens.kind, 'invite'),
    isNull(authTokens.usedAt),
  );
  return withSystem(projectId, async (tx) => {
    if (query.kind === 'manager') {
      const rows = await tx
        .select({ user: users, inviteExpiresAt: authTokens.expiresAt })
        .from(users)
        .leftJoin(authTokens, openInvite)
        .where(eq(users.role, 'manager'))
        // id breaks ties (seeded users share a created_at), so a row never moves when it is updated.
        .orderBy(users.createdAt, users.id);
      return rows.map((r) => summary(r.user, null, r.inviteExpiresAt));
    }
    const rows = await tx
      .select({ user: users, inviteExpiresAt: authTokens.expiresAt })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .leftJoin(authTokens, openInvite)
      .where(and(eq(projectMembers.projectId, query.projectId), eq(users.role, 'client')))
      .orderBy(users.createdAt, users.id);
    return rows.map((r) => summary(r.user, query.projectId, r.inviteExpiresAt));
  });
}

/** The person an action is about, once the caller is known to be allowed to act on them. */
async function loadTarget(
  session: ResolvedSession,
  userId: string,
): Promise<{ user: UserRow; projectId: string | null }> {
  const target = await withSystem(null, async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, userId));
    if (!u) return null;
    const [m] = await tx
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(eq(projectMembers.userId, userId));
    return { user: u, projectId: m?.projectId ?? null };
  });
  if (!target) throw new AppError('NOT_FOUND');

  // Authorisation first, so a caller who may not touch this person learns nothing else about them.
  // F15e-04 / R1-03: a manager targeting another staff user gets 404 (matching an unknown UUID)
  // rather than 403, so staff user ids cannot be enumerated.
  const want = actionFor(target.user.role, target.projectId);
  if (!can(session, want.action, want.projectId)) {
    throw new AppError(session.role === 'manager' ? 'NOT_FOUND' : 'FORBIDDEN');
  }
  return target;
}

/**
 * Sends a fresh 72-hour link to someone who has not accepted yet; the earlier link stops working. Managers need
 * user.manage (super admin), client users clientuser.manage. An active or disabled account is refused.
 */
export async function resendInvite(
  session: ResolvedSession,
  userId: string,
  o: { appUrl: string; now?: Date },
): Promise<UserSummary> {
  const now = o.now ?? new Date();
  const { user: target, projectId } = await loadTarget(session, userId);
  const refused = (u: UserRow) => u.status !== 'invited' || u.role === 'super_admin';
  if (refused(target)) throw new AppError('CONFLICT'); // before the limits: a refusal costs nothing
  await chargeInviteLimits(session, target, now);

  const { user, deliver } = await withSystem(projectId, async (tx) => {
    await lockInvite(tx, userId);
    // Read again under the lock: they may have accepted, been disabled or been deleted meanwhile.
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for('key share');
    if (!u) throw new AppError('NOT_FOUND');
    if (refused(u)) throw new AppError('CONFLICT');
    const [p] = projectId
      ? await tx.select({ name: projects.name }).from(projects).where(eq(projects.id, projectId))
      : [];
    return issueInviteTx(tx, session, u, {
      projectId,
      projectName: p?.name ?? null,
      reissued: true,
      appUrl: o.appUrl,
      now,
    });
  });
  await deliver(); // after commit, as in inviteUser
  return user;
}

/** Enabling returns the person to `active` when they already have a password, otherwise to `invited`. */
export async function setUserStatus(
  session: ResolvedSession,
  userId: string,
  to: 'active' | 'disabled',
  now: Date = new Date(),
): Promise<UserSummary> {
  const { user, projectId } = await loadTarget(session, userId);
  if (user.id === session.userId || user.role === 'super_admin') throw new AppError('CONFLICT');

  const next: UserStatus = to === 'disabled' ? 'disabled' : user.pwHash ? 'active' : 'invited';
  if (user.status === next || (to === 'active' && user.status === 'invited')) {
    throw new AppError('CONFLICT');
  }

  return withSystem(projectId, async (tx) => {
    await lockInvite(tx, userId);
    const [updated] = await tx
      .update(users)
      .set({ status: next })
      .where(eq(users.id, user.id))
      .returning();
    if (!updated) throw new AppError('NOT_FOUND');
    let devicesRevoked = 0;
    if (next === 'disabled') {
      await revokeAllSessions(tx, user.id);
      devicesRevoked = await revokeAllDevices(tx, user.id);
      await revokeLiveTokens(tx, user.id, now);
    }
    await audit(tx, {
      actor: actorOf(session),
      action: 'user.status_changed',
      projectId,
      entity: 'user',
      entityId: user.id,
      meta: { from: user.status, to: next, ...(devicesRevoked > 0 && { devicesRevoked }) },
    });
    return summary(updated, projectId);
  });
}

/**
 * Deletes a manager for good (super admin only). Sessions, devices, tokens and tour progress cascade; the leads and
 * tasks they owned become unassigned and their notes keep no author (foreign keys set null). Another staff account,
 * the super admin, yourself or a client user is refused. One audit row with no personal data.
 */
export async function deleteManager(
  session: ResolvedSession,
  userId: string,
): Promise<{ ok: true }> {
  assertCan(session, { action: 'user.manage' });
  if (userId === session.userId) throw new AppError('CONFLICT');
  return withSystem(null, async (tx) => {
    await lockInvite(tx, userId);
    const [u] = await tx
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    if (!u || u.role !== 'manager') throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'user.deleted',
      projectId: null,
      entity: 'user',
      entityId: u.id,
      meta: { role: u.role, status: u.status },
    });
    await tx.delete(users).where(and(eq(users.id, u.id), eq(users.role, 'manager')));
    return { ok: true as const };
  });
}

/**
 * Deletes one client user for good (staff, clientuser.manage on the project). Sessions, trusted devices and any open
 * invite link go with the row; the project, its leads and its chats stay. A person of another client, a staff account
 * and an unknown id all answer 404. One audit row with no personal data.
 */
export async function deleteClientUser(
  session: ResolvedSession,
  projectId: string,
  userId: string,
): Promise<{ ok: true }> {
  assertCan(session, { action: 'clientuser.manage', projectId });
  if (userId === session.userId) throw new AppError('CONFLICT');
  return withSystem(projectId, async (tx) => {
    await lockInvite(tx, userId);
    const [u] = await tx
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .innerJoin(projectMembers, eq(projectMembers.userId, users.id))
      .where(
        and(
          eq(users.id, userId),
          eq(users.role, 'client'),
          eq(projectMembers.projectId, projectId),
        ),
      )
      .for('update', { of: users });
    if (!u) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'user.deleted',
      projectId,
      entity: 'user',
      entityId: u.id,
      meta: { role: u.role, status: u.status },
    });
    await removeClientUsersTx(tx, [u.id]);
    return { ok: true as const };
  });
}

/** Who invited this person and for which client, for the accept screen. Nothing is consumed. */
export async function inspectInvite(
  rawToken: string,
  now: Date = new Date(),
  ip?: string,
): Promise<InviteInfoResponse> {
  if (ip) {
    const limited = await withSystem(null, async (tx) => {
      const r = await hit(tx, rateKey('token_use', ip), rules.tokenUse, now);
      return r.allowed ? null : r.retryAfterSec;
    });
    if (limited !== null) throw new AppError('RATE_LIMITED', { retryAfterSec: limited });
  }
  const info = await withSystem(null, async (tx) => {
    const live = await peekToken(tx, rawToken, 'invite', now);
    if (!live) return null;
    const [u] = await tx.select().from(users).where(eq(users.id, live.userId));
    if (!u || u.status !== 'invited') return null;
    const inviter = u.invitedBy
      ? (await tx.select({ name: users.name }).from(users).where(eq(users.id, u.invitedBy)))[0]
      : undefined;
    const [m] = await tx
      .select({ name: projects.name })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(eq(projectMembers.userId, u.id));
    return { user: u, inviterName: inviter?.name ?? null, projectName: m?.name ?? null };
  });
  if (!info) throw new AppError('NOT_FOUND'); // used, expired or forged: one answer
  return {
    // The seeded super admin also arrives here; the screen shows only the name and masked email.
    kind: info.user.role === 'client' ? 'client' : 'manager',
    name: info.user.name,
    maskedEmail: maskEmail(info.user.email),
    inviterName: info.inviterName,
    projectName: info.projectName,
  };
}

/** Sets the password, activates the account and starts the sign-in at the code step. */
export async function acceptInvite(
  input: { token: string; password: string },
  now: Date = new Date(),
  ip?: string,
): Promise<PendingSessionResponse> {
  await allowPasswordSet(input.token, 'invite', now, ip);
  const pwHash = await hashNewPassword(input.password); // after the token is live, outside the transaction

  const out = await withSystem(null, async (tx) => {
    const consumed = await consumeToken(tx, input.token, 'invite', now);
    if (!consumed) throw new AppError('NOT_FOUND');
    const [u] = await tx.select().from(users).where(eq(users.id, consumed.userId));
    if (!u || u.status !== 'invited') throw new AppError('NOT_FOUND');

    const limit = await hit(tx, rateKey('code_send', u.id), rules.codeSend, now);
    if (!limit.allowed) throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });

    await tx.update(users).set({ pwHash, status: 'active' }).where(eq(users.id, u.id));
    const session = await createSession(tx, u.id, 'pending_2fa', now);
    const { code } = await issueCode(tx, u.id, session.id, now);
    await audit(tx, {
      actor: actorOf({ userId: u.id, role: u.role }),
      action: 'user.invite_accepted',
      entity: 'user',
      entityId: u.id,
      meta: { role: u.role },
    });
    return { user: u, session, code };
  });

  await sendEmail({
    to: out.user.email,
    template: 'code',
    locale: out.user.locale,
    data: { code: out.code, expiresInMinutes: CODE_TTL_MS / 60_000 },
  });
  return {
    stage: 'pending_2fa',
    sessionToken: out.session.token,
    expiresAt: out.session.expiresAt.toISOString(),
    maskedEmail: maskEmail(out.user.email),
  };
}

/**
 * R5 S2: deletes client users inside the caller's transaction (a client is deleted with its people). Deletes nothing
 * unless every id is a `client` user, and only those ids. Sessions, trusted devices and auth tokens cascade from
 * `users`. Returns how many rows went. Runs as the system role, so the caller has already checked can().
 */
export async function removeClientUsersTx(tx: Tx, userIds: string[]): Promise<number> {
  if (userIds.length === 0) return 0;
  const rows = await tx
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(inArray(users.id, userIds));
  if (rows.length !== new Set(userIds).size || rows.some((r) => r.role !== 'client')) {
    throw new AppError('CONFLICT');
  }
  const gone = await tx
    .delete(users)
    .where(and(inArray(users.id, userIds), eq(users.role, 'client')))
    .returning({ id: users.id });
  return gone.length;
}
