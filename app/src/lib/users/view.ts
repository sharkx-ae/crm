import type { InviteRequest, UserSummary } from '../../contracts/auth.ts';

// What the Team and Client users screens show and offer (M17 S1, M19 S2), decided here so it can be tested.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type Expiry = {
  expired: boolean;
  /** Under `users.expiry`. */
  key:
    | 'left.soon'
    | 'left.hour'
    | 'left.hours'
    | 'ago.soon'
    | 'ago.hour'
    | 'ago.hours'
    | 'ago.day'
    | 'ago.days'
    | 'noLink';
  n: number;
};

/** How long an invite link still works, rounded as the web rounds it (web/src/lib/users/invite-expiry.ts). */
export function inviteExpiry(at: string | null, now: number): Expiry {
  if (!at) return { expired: true, key: 'noLink', n: 0 };
  const left = new Date(at).getTime() - now;
  if (left > 0) {
    if (left < HOUR) return { expired: false, key: 'left.soon', n: 0 };
    const n = Math.round(left / HOUR);
    return { expired: false, key: n === 1 ? 'left.hour' : 'left.hours', n };
  }
  const ago = -left;
  if (ago < HOUR) return { expired: true, key: 'ago.soon', n: 0 };
  if (ago < DAY) {
    const n = Math.floor(ago / HOUR);
    return { expired: true, key: n === 1 ? 'ago.hour' : 'ago.hours', n };
  }
  const n = Math.floor(ago / DAY);
  return { expired: true, key: n === 1 ? 'ago.day' : 'ago.days', n };
}

export type StatusLine = {
  pill: 'active' | 'invited' | 'disabled' | 'expired';
  /** The muted words beside the pill: a key under `users`, or none. */
  detail: {
    key: `expiry.${Expiry['key']}` | 'signsIn' | 'cannotSignIn' | 'inProjects';
    n: number;
  } | null;
};

export function statusLine(user: UserSummary, now: number): StatusLine {
  if (user.status === 'invited') {
    const e = inviteExpiry(user.inviteExpiresAt, now);
    return {
      pill: e.expired ? 'expired' : 'invited',
      detail: { key: `expiry.${e.key}`, n: e.n },
    };
  }
  // A manager's row says nothing more, as on the web's Team.
  if (user.role !== 'client') return { pill: user.status, detail: null };
  if (user.status === 'disabled')
    return { pill: 'disabled', detail: { key: 'cannotSignIn', n: 0 } };
  return {
    pill: 'active',
    detail:
      user.otherProjects > 0
        ? { key: 'inProjects', n: user.otherProjects + 1 }
        : { key: 'signsIn', n: 0 },
  };
}

export type UserAction = 'resend' | 'enable' | 'disable' | 'resetTour' | 'delete';

/** The rows of the actions sheet. `projectId` null is a manager: Delete stays on the web (decided 2026-12-27). */
export function userActions(user: UserSummary, projectId: string | null): UserAction[] {
  const first: UserAction =
    user.status === 'invited' ? 'resend' : user.status === 'disabled' ? 'enable' : 'disable';
  // Someone invited can be disabled too (the mockup shows both rows).
  const rows: UserAction[] = first === 'resend' ? ['resend', 'disable'] : [first];
  return [...rows, projectId === null ? 'resetTour' : 'delete'];
}

/** In another client project too: only this one goes. Otherwise the account goes (R17). Keys under `users`. */
export const deleteTexts = (otherProjects: number): 'remove' | 'delete' =>
  otherProjects > 0 ? 'remove' : 'delete';

/** Disable is for the whole account, so someone in more projects loses all of them. */
export const disableBody = (otherProjects: number): 'disable.body' | 'disable.bodyAll' =>
  otherProjects > 0 ? 'disable.bodyAll' : 'disable.body';

/** The web's check. */
export const emailOk = (email: string) => /^\S+@\S+\.\S+$/.test(email.trim());

export const canSend = (name: string, email: string) => name.trim() !== '' && email.includes('@');

/** `projectId` null invites a manager; otherwise the client project the form was opened in. */
export function inviteBody(projectId: string | null, name: string, email: string): InviteRequest {
  const who = { name: name.trim(), email: email.trim() };
  return projectId === null ? { kind: 'manager', ...who } : { kind: 'client', projectId, ...who };
}

/** Someone who already uses YAN CRM joins at once (R17); there is no invite to accept. */
export const inviteDone = (user: UserSummary): 'form.added' | 'form.sent' =>
  user.status === 'active' ? 'form.added' : 'form.sent';

/** The guarded path a sheet or form belongs to, by the kind of person it acts on. */
export const usersPath = (projectId: string | null) =>
  projectId === null ? '/team' : '/settings/client-users';
