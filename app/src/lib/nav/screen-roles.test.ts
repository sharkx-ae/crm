import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Role } from '../../contracts/common.ts';
import { type Action, can } from '../../contracts/session.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person } from '../testing/phone.ts';

const phone = fakePhone();
const { userStore } = await import('../data/user-store.ts');
const { LeadsQueryProvider } = await import('../data/leads-query.tsx');

// What the api asks for behind each screen that not every role may open. Written by hand from the api's own routes and not
// read from the Menu, so that a wrong row or a wrong guard is noticed: `ticket.create` was once refused to everyone.
// The parameters choose the kind of screen, where one file has two.
const NEEDS: [file: string, action: Action, params?: Record<string, string>][] = [
  ['audit', 'audit.read'],
  ['audit-filters', 'audit.read'],
  ['client-actions', 'agency.read'],
  ['client-edit', 'project.update'],
  ['client-new', 'project.create'],
  ['clients', 'agency.read'],
  ['connections', 'agency.read'],
  ['connections-filters', 'agency.read'],
  ['contact-delete', 'contact.delete'],
  ['contact-filter', 'contact.read'],
  ['contact/[id]', 'contact.read'],
  ['contacts', 'contact.read'],
  ['hours-time', 'project.update'],
  ['hours-zone', 'project.update'],
  ['import-leads', 'integration.manage'],
  ['integration-disconnect', 'integration.manage'],
  ['integrations/[platform]', 'integration.manage'],
  ['integrations/index', 'integration.manage'],
  ['appointment-pick', 'lead.update'],
  ['lead-actions', 'lead.update'],
  ['lead-delete', 'lead.delete'],
  ['lead-edit', 'lead.update'],
  ['lead-note', 'chat.note'],
  ['number-delete', 'contact.delete'],
  ['pipeline', 'pipeline.manage'],
  ['pipeline-filters', 'pipeline.manage'],
  ['pipeline-move', 'pipeline.manage'],
  ['reports', 'report.read'],
  ['settings/client-type', 'project.update'],
  ['settings/client-users', 'clientuser.manage'],
  ['settings/conversion', 'conversion.manage'],
  ['settings/hours', 'project.update'],
  ['settings/qualification', 'qualification.manage'],
  ['settings/stages', 'pipeline.manage'],
  ['setup-choose', 'integration.manage'],
  ['setup-fields', 'integration.manage'],
  ['setup-sign-in', 'integration.manage'],
  ['setup-target', 'integration.manage'],
  ['setup-webhook', 'integration.manage'],
  ['stage-actions', 'pipeline.manage'],
  ['stage-delete', 'pipeline.manage'],
  ['stage-edit', 'pipeline.manage'],
  ['support/index', 'ticket.read'],
  ['support/new', 'ticket.create'],
  ['team', 'user.manage'],
  ['ticket-status', 'ticket.manage'],
  ['user-actions', 'user.manage', { target: 'manager' }],
  ['user-actions', 'clientuser.manage', { target: 'client' }],
  ['user-confirm', 'user.manage', { target: 'manager', kind: 'disable' }],
  ['user-confirm', 'clientuser.manage', { target: 'client', kind: 'disable' }],
  ['user-invite', 'user.manage', { kind: 'manager' }],
  ['user-invite', 'clientuser.manage', { kind: 'client' }],
  ['website-form', 'integration.manage'],
  ['website-key', 'integration.manage'],
  ['whatsapp-connect', 'integration.manage'],
];
/** Open to every role: every action behind them is, or the screen itself leaves out what a role may not do. */
const EVERYONE = [
  '(tabs)/_layout',
  '(tabs)/inbox',
  '(tabs)/leads',
  '(tabs)/overview',
  '(tabs)/tasks',
  '+not-found',
  '_layout',
  'chat/[id]',
  'code',
  'export-sheet',
  'forgot-password',
  'inbox-numbers',
  'index',
  'lead-assign',
  'lead-filters',
  'lead-mark',
  'lead/[id]',
  'more',
  'notifications',
  'project-picker',
  'reports-filters',
  'reports-range',
  'reports-sort',
  'settings/index', // the App group for everyone (M24 S4); the client project rows are left out for a client user
  'sheet-demo',
  'sign-in',
  'sign-out',
  'states-demo',
  'support/[id]',
  'task/[id]',
];
const ROLES: Role[] = ['super_admin', 'manager', 'client'];
const user = { id: 'u1', name: 'Omar', email: 'omar@example.com', status: 'active' };

/** True when the screen itself is drawn, false for the not-found screen. */
const opens = async (file: string, params: Record<string, string>) => {
  phone.params = { id: 'x', projectId: PROJECT, platform: 'google', numberId: 'n1', ...params };
  phone.api = new Proxy({}, { get: () => () => new Promise(() => undefined) });
  if (params.target)
    userStore.set({ user, projectId: params.target === 'client' ? PROJECT : null } as never);
  const { default: Screen } = await import(/* @vite-ignore */ `../../app/${file}.tsx`);
  return !phone
    .show(LeadsQueryProvider, { children: { type: Screen, props: {} } })
    .words()
    .includes(t('shell.notFound.title'));
};

describe('who may open which screen, compared with the api', () => {
  const ready = phone.project;

  it('knows every screen', () => {
    const files = readdirSync('src/app', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => f.replace('.tsx', ''));
    expect([...new Set([...NEEDS.map(([f]) => f), ...EVERYONE])].sort()).toEqual(files.sort());
  });

  it.each(NEEDS)('%s needs %s %o', async (file, action, params = {}) => {
    for (const role of ROLES) {
      phone.me = person(role);
      const allowed = can(phone.me, action, PROJECT);
      phone.project = ready;
      expect([role, 'a project', await opens(file, params)]).toEqual([role, 'a project', allowed]);
      phone.project = { status: 'loading', reload: () => undefined };
      expect([role, 'loading', await opens(file, params)]).toEqual([role, 'loading', allowed]);
    }
  });
});
