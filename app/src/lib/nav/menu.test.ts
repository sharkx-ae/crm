import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Role } from '../../contracts/common.ts';
import { MENU, type MenuRow, mayOpen, menuFor } from './menu.ts';
import { menuLabel } from './menu-label.ts';

const P1 = '00000000-0000-4000-8000-000000000001';
const P2 = '00000000-0000-4000-8000-000000000002';
const person = (role: Role, projectIds: string[] = []) => ({
  role,
  projectIds,
  stage: 'active' as const,
});
const client = person('client', [P1]);
const manager = person('manager');
const superAdmin = person('super_admin');

const shown = (me: ReturnType<typeof person>, projectId: string | null, menu?: MenuRow[]) =>
  menuFor(me, projectId, menu).map((g) => [g.group, ...g.rows.map((r) => r.key)]);

// Rows of screens that are not built yet, to prove the rules of every group.
const STAFF: Role[] = ['super_admin', 'manager'];
const ALL: Role[] = [...STAFF, 'client'];
const row = (r: Pick<MenuRow, 'key' | 'group' | 'roles' | 'action' | 'perProject'>): MenuRow => ({
  icon: 'list',
  path: `/${r.key}`,
  ...r,
});
const FULL: MenuRow[] = [
  row({ key: 'team', group: 'admin', roles: ALL, action: 'user.manage', perProject: false }),
  row({
    key: 'pipeline',
    group: 'workspace',
    roles: STAFF,
    action: 'pipeline.manage',
    perProject: true,
  }),
  row({ key: 'reports', group: 'workspace', roles: ALL, action: 'report.read', perProject: true }),
  row({ key: 'clients', group: 'agency', roles: STAFF, action: 'agency.read', perProject: false }),
];

describe('the Menu rows', () => {
  it('today: everyone has Reports, a client user has Support, staff have Contacts, Pipeline, Client projects and Support tickets', () => {
    expect(shown(client, P1)).toEqual([
      ['workspace', 'reports'],
      ['setup', 'integrations', 'settings', 'support'],
    ]);
    for (const staff of [manager, superAdmin])
      expect(shown(staff, P1)).toEqual([
        ['workspace', 'contacts', 'pipeline', 'reports'],
        ['setup', 'integrations', 'clientUsers', 'settings'],
        ['agency', 'clients', 'connections', 'tickets'],
        ...(staff.role === 'super_admin' ? [['admin', 'team', 'audit']] : []),
      ]);
    expect(mayOpen(client, '/contacts', P1)).toBe(false);
    expect(mayOpen(client, '/pipeline', P1)).toBe(false);
    expect(mayOpen(client, '/clients', P1)).toBe(false);
  });

  it('Client users is a row for staff, after Integrations, of the chosen client project (M24)', () => {
    const path = '/settings/client-users';
    for (const staff of [manager, superAdmin]) {
      const setup = menuFor(staff, P1)
        .find((g) => g.group === 'setup')
        ?.rows.map((r) => r.key);
      expect(setup?.indexOf('clientUsers')).toBe((setup?.indexOf('integrations') ?? -1) + 1);
      expect(shown(staff, null).flat()).not.toContain('clientUsers');
      expect(mayOpen(staff, path, P1)).toBe(true);
      expect(mayOpen(staff, path, null)).toBe(true); // by a link while the projects load
    }
    expect(shown(client, P1).flat()).not.toContain('clientUsers');
    expect(mayOpen(client, path, P1)).toBe(false);
    expect(mayOpen(client, path, null)).toBe(false);
    expect(menuLabel('clientUsers', 'manager')).toBe('Client users');
  });

  it('each role sees exactly its rows, groups in order, no empty group', () => {
    expect(shown(client, P1, FULL)).toEqual([['workspace', 'reports']]);
    expect(shown(manager, P1, FULL)).toEqual([
      ['workspace', 'pipeline', 'reports'],
      ['agency', 'clients'],
    ]);
    expect(shown(superAdmin, P1, FULL)).toEqual([
      ['workspace', 'pipeline', 'reports'],
      ['agency', 'clients'],
      ['admin', 'team'],
    ]);
  });

  it('can() decides: a row that lists a role without the action stays hidden', () => {
    expect(shown(client, P1, FULL).flat()).not.toContain('team');
    expect(mayOpen(manager, '/team', P1, FULL)).toBe(false);
  });

  it('no client project: what is about one is hidden, Settings stays for everyone (M24 S4)', () => {
    expect(shown(manager, null, FULL)).toEqual([['agency', 'clients']]);
    expect(shown(client, null)).toEqual([['setup', 'settings']]);
    expect(shown({ ...client, projectIds: [] }, null)).toEqual([['setup', 'settings']]);
    for (const staff of [manager, superAdmin])
      expect(shown(staff, null)[0]).toEqual(['setup', 'settings']);
    for (const me of [client, manager, superAdmin])
      expect(mayOpen(me, '/settings', null)).toBe(true);
  });

  it("another project's row is hidden from a client user", () => {
    expect(shown(client, P2, FULL)).toEqual([]);
  });
});

describe('mayOpen', () => {
  it('a screen without a row for this person is refused, also while the projects load', () => {
    expect(mayOpen(client, '/pipeline', P1, FULL)).toBe(false);
    expect(mayOpen(client, '/pipeline', null, FULL)).toBe(false);
    expect(mayOpen(manager, '/pipeline', P1, FULL)).toBe(true);
    expect(mayOpen(client, '/nowhere', P1, FULL)).toBe(false);
  });

  it('while the projects load, a person with the row reaches the screen and its own loading state', () => {
    expect(mayOpen(client, '/reports', null, FULL)).toBe(true);
    expect(mayOpen(client, '/reports', P2, FULL)).toBe(false);
  });

  it('Support opens for every role through its own row', () => {
    for (const me of [client, manager, superAdmin]) expect(mayOpen(me, '/support', P1)).toBe(true);
  });
});

describe('the table', () => {
  it('every row has a screen', () => {
    const app = fileURLToPath(new URL('../../app', import.meta.url).href);
    for (const { path } of MENU) {
      const found = [`${app}${path}.tsx`, `${app}${path}/index.tsx`].some((f) => existsSync(f));
      expect(found, path).toBe(true);
    }
  });

  it('no row twice', () => {
    expect(new Set(MENU.map((r) => r.key)).size).toBe(MENU.length);
  });

  it('a client user reads Connectors, staff read Integrations', () => {
    expect(menuLabel('integrations', 'client')).toBe('Connectors');
    expect(menuLabel('integrations', 'manager')).toBe('Integrations');
    expect(menuLabel('reports', 'client')).toBe('Reports');
  });
});
