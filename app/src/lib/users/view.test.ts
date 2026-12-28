import { describe, expect, it } from 'vitest';
import type { UserSummary } from '../../contracts/auth.ts';
import { inviteRequest } from '../../contracts/auth.ts';
import { t } from '../i18n/index.ts';
import {
  canSend,
  deleteTexts,
  disableBody,
  emailOk,
  inviteBody,
  inviteDone,
  inviteExpiry,
  statusLine,
  userActions,
  usersPath,
} from './view.ts';

const P = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-12-28T10:00:00Z');
const at = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
const user = (o: Partial<UserSummary> = {}): UserSummary => ({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Layla Haddad',
  email: 'layla@example.com',
  role: 'client',
  status: 'active',
  projectId: P,
  createdAt: at(-100),
  inviteExpiresAt: null,
  otherProjects: 0,
  ...o,
});

describe('which delete and disable words are used (R17)', () => {
  it('another project: remove from this one; none: delete the account', () => {
    expect(deleteTexts(0)).toBe('delete');
    expect(deleteTexts(1)).toBe('remove');
    expect(t(`users.${deleteTexts(0)}.title`)).toBe('Delete this user?');
    expect(t(`users.${deleteTexts(2)}.title`)).toBe('Remove from this project?');
  });
  it('disabling someone in more projects says they lose all of them', () => {
    expect(t(`users.${disableBody(0)}`)).not.toContain('any of their projects');
    expect(t(`users.${disableBody(1)}`)).toContain('any of their projects');
  });
});

describe('the invite link', () => {
  it('counts hours while it works and after it stopped', () => {
    expect(inviteExpiry(at(41), NOW)).toEqual({ expired: false, key: 'left.hours', n: 41 });
    expect(inviteExpiry(at(1.2), NOW)).toEqual({ expired: false, key: 'left.hour', n: 1 });
    expect(inviteExpiry(at(0.5), NOW)).toEqual({ expired: false, key: 'left.soon', n: 0 });
    expect(inviteExpiry(at(-5), NOW)).toEqual({ expired: true, key: 'ago.hours', n: 5 });
    expect(inviteExpiry(at(-49), NOW)).toEqual({ expired: true, key: 'ago.days', n: 2 });
    expect(inviteExpiry(null, NOW)).toEqual({ expired: true, key: 'noLink', n: 0 });
  });
  it('an invited person shows it, and reads expired when it stopped', () => {
    const open = statusLine(user({ status: 'invited', inviteExpiresAt: at(41) }), NOW);
    expect(open).toEqual({ pill: 'invited', detail: { key: 'expiry.left.hours', n: 41 } });
    expect(t(`users.${open.detail?.key ?? 'signsIn'}`, { n: 41 })).toBe('Link expires in 41 hours');
    expect(statusLine(user({ status: 'invited', inviteExpiresAt: at(-1) }), NOW).pill).toBe(
      'expired',
    );
  });
  it('the other states: client users say how they sign in, managers nothing', () => {
    expect(statusLine(user({ otherProjects: 1 }), NOW).detail).toEqual({ key: 'inProjects', n: 2 });
    expect(statusLine(user(), NOW).detail?.key).toBe('signsIn');
    expect(statusLine(user({ status: 'disabled' }), NOW).detail?.key).toBe('cannotSignIn');
    expect(statusLine(user({ role: 'manager' }), NOW).detail).toBeNull();
  });
});

describe('the actions sheet', () => {
  it('client users: resend only for an invite, and Delete', () => {
    expect(userActions(user({ status: 'invited' }), P)).toEqual(['resend', 'disable', 'delete']);
    expect(userActions(user(), P)).toEqual(['disable', 'delete']);
    expect(userActions(user({ status: 'disabled' }), P)).toEqual(['enable', 'delete']);
  });
  it('managers: a tour reset and no Delete', () => {
    for (const status of ['invited', 'active', 'disabled'] as const) {
      const rows = userActions(user({ role: 'manager', status }), null);
      expect(rows).toContain('resetTour');
      expect(rows).not.toContain('delete');
    }
  });
  it('is guarded by the kind it acts on', () => {
    expect(usersPath(null)).toBe('/team');
    expect(usersPath(P)).toBe('/settings/client-users');
  });
});

describe('the invite form', () => {
  it('sends the project it was opened in, trimmed, in a body the api accepts', () => {
    const client = inviteBody(P, ' Nadia ', ' nadia@example.com ');
    expect(client).toEqual({
      kind: 'client',
      projectId: P,
      name: 'Nadia',
      email: 'nadia@example.com',
    });
    expect(inviteRequest.safeParse(client).success).toBe(true);
    expect(inviteBody(null, 'Marc', 'marc@example.com')).toEqual({
      kind: 'manager',
      name: 'Marc',
      email: 'marc@example.com',
    });
  });
  it('needs a name and an email before the api is asked', () => {
    expect(canSend('  ', 'a@b.co')).toBe(false);
    expect(canSend('A', 'ab.co')).toBe(false);
    expect(canSend('A', 'a@b.co')).toBe(true);
    expect(emailOk('a@b')).toBe(false);
    expect(emailOk(' a@b.co ')).toBe(true);
  });
  it('someone added at once has access, everyone else got an invite', () => {
    expect(inviteDone(user())).toBe('form.added');
    expect(inviteDone(user({ status: 'invited' }))).toBe('form.sent');
  });
});
