import type { IconName } from '../../components/ui/icon.tsx';
import type { Role } from '../../contracts/common.ts';
import { type Action, can, type Session } from '../../contracts/session.ts';

// The one table behind the Menu and the screen guard (M13 S1), the phone's copy of web/src/lib/nav/routes.ts. Pure, so
// the tests run it without a screen.
export type MenuKey =
  | 'contacts'
  | 'pipeline'
  | 'reports'
  | 'integrations'
  | 'clientUsers'
  | 'settings'
  | 'support'
  | 'clients'
  | 'connections'
  | 'tickets'
  | 'team'
  | 'audit';

export type MenuGroup = 'workspace' | 'setup' | 'agency' | 'admin';

export type MenuRow = {
  key: MenuKey;
  group: MenuGroup;
  icon: IconName;
  /** The screen's path: its file under src/app must exist (tested). */
  path: string;
  /** Who has the row. `can()` still decides: this only narrows it, as on the web. */
  roles: readonly Role[];
  /** `null`: everyone signed in (Settings, M24 S4: it holds the theme of this phone). */
  action: Action | null;
  /** Follows the chosen client project; hidden while there is none. */
  perProject: boolean;
};

const STAFF: readonly Role[] = ['super_admin', 'manager'];
const CLIENT: readonly Role[] = ['client'];
const SUPER: readonly Role[] = ['super_admin'];

/**
 * ADD A ROW HERE, in the order the Menu shows it, and only when its screen exists. Names (shell.json `nav`) and icons of
 * all M13 rows are already in place. Wrap the screen in `<RequireRoute path="...">` so a link obeys the same row.
 */
// biome-ignore format: one row, one line
export const MENU: readonly MenuRow[] = [
  { key: 'contacts', group: 'workspace', icon: 'contact', path: '/contacts', roles: STAFF, action: 'contact.read', perProject: true },
  { key: 'pipeline', group: 'workspace', icon: 'board', path: '/pipeline', roles: STAFF, action: 'pipeline.manage', perProject: true },
  { key: 'reports', group: 'workspace', icon: 'chart', path: '/reports', roles: [...STAFF, ...CLIENT], action: 'report.read', perProject: true },
  { key: 'integrations', group: 'setup', icon: 'plug', path: '/integrations', roles: [...STAFF, ...CLIENT], action: 'integration.manage', perProject: true },
  { key: 'clientUsers', group: 'setup', icon: 'leads', path: '/settings/client-users', roles: STAFF, action: 'clientuser.manage', perProject: true },
  { key: 'settings', group: 'setup', icon: 'gear', path: '/settings', roles: [...STAFF, ...CLIENT], action: null, perProject: false },
  { key: 'support', group: 'setup', icon: 'help', path: '/support', roles: CLIENT, action: 'ticket.read', perProject: true },
  { key: 'clients', group: 'agency', icon: 'briefcase', path: '/clients', roles: STAFF, action: 'agency.read', perProject: false },
  { key: 'connections', group: 'agency', icon: 'link', path: '/connections', roles: STAFF, action: 'agency.read', perProject: false },
  { key: 'tickets', group: 'agency', icon: 'help', path: '/support', roles: STAFF, action: 'ticket.read', perProject: false },
  { key: 'team', group: 'admin', icon: 'leads', path: '/team', roles: SUPER, action: 'user.manage', perProject: false },
  { key: 'audit', group: 'admin', icon: 'shield', path: '/audit', roles: SUPER, action: 'audit.read', perProject: false },
];

/**
 * Screens that no Menu row opens directly, or not yet: `RequireRoute` obeys these rules, and the Menu never shows them.
 * The Settings screens are opened from the Settings list (lib/nav/settings-rows.ts), each with its own action, as the web's tabs.
 */
export type Guarded = Pick<MenuRow, 'path' | 'roles' | 'action' | 'perProject'>;
// biome-ignore format: one row, one line
export const GUARDED: readonly Guarded[] = [
  { path: '/settings/qualification', roles: STAFF, action: 'qualification.manage', perProject: true },
  { path: '/settings/conversion', roles: STAFF, action: 'conversion.manage', perProject: true },
  { path: '/settings/client-type', roles: STAFF, action: 'project.update', perProject: true },
  { path: '/settings/hours', roles: STAFF, action: 'project.update', perProject: true },
  { path: '/settings/stages', roles: STAFF, action: 'pipeline.manage', perProject: true },
];

const GROUPS: readonly MenuGroup[] = ['workspace', 'setup', 'agency', 'admin'];

type Person = Pick<Session, 'role' | 'projectIds' | 'stage'>;

const allowed = (me: Person, row: Guarded, projectId: string | null) =>
  row.roles.includes(me.role) &&
  (row.perProject
    ? projectId !== null && (row.action === null || can(me, row.action, projectId))
    : row.action === null || can(me, row.action));

/** The groups this person sees, in order; a group with no rows is left out. */
export function menuFor(
  me: Person,
  projectId: string | null,
  menu: readonly MenuRow[] = MENU,
): { group: MenuGroup; rows: MenuRow[] }[] {
  return GROUPS.map((group) => ({
    group,
    rows: menu.filter((row) => row.group === group && allowed(me, row, projectId)),
  })).filter((g) => g.rows.length > 0);
}

/**
 * May this person open the screen at `path` (also by a link)? Without a client project yet (still loading, or none), only
 * the role is checked: the screen then shows its own loading or "no client project" state, and the api has the last word.
 */
export function mayOpen(
  me: Person,
  path: string,
  projectId: string | null,
  menu: readonly Guarded[] = [...MENU, ...GUARDED],
): boolean {
  return menu.some(
    (row) =>
      row.path === path &&
      (row.perProject && projectId === null
        ? row.roles.includes(me.role)
        : allowed(me, row, projectId)),
  );
}
