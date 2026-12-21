import type { Role } from '../../contracts/common.ts';
import type { TourState } from '../../contracts/tour.ts';
import { TOUR_VERSION } from '../../contracts/tour.ts';
import { visibleNav } from '../nav/config.ts';
import { type RouteKey, routePath } from '../nav/routes.ts';

export const WELCOME_ID = 'welcome' as const;
export const WELCOME_VERSION = TOUR_VERSION.welcome;

/** Card side relative to the highlighted control. `start` and `end` follow the writing direction. */
export type TourPlacement = 'top' | 'bottom' | 'start' | 'end';

export type TourStepDef = {
  id: string;
  roles: readonly Role[];
  titleKey: string;
  bodyKey: string;
  /** `data-tour` value. Absent on the welcome and finish cards. */
  target?: string;
  /** Used when the primary target is not on the page (no leads yet, Connect already done). */
  fallback?: string;
  route?: RouteKey;
  area?: 'agency' | 'project';
  /** Dropped unless this item is in the rail for `area`. */
  nav?: RouteKey;
  placement?: TourPlacement;
};

const STAFF = ['super_admin', 'manager'] as const satisfies readonly Role[];
const SUPER = ['super_admin'] as const satisfies readonly Role[];
const CLIENT = ['client'] as const satisfies readonly Role[];

const step = (
  id: string,
  roles: readonly Role[],
  extra: Omit<TourStepDef, 'id' | 'roles' | 'titleKey' | 'bodyKey'> = {},
): TourStepDef => ({
  id,
  roles,
  titleKey: `${roles === CLIENT ? 'client' : 'staff'}.${id}.title`,
  bodyKey: `${roles === CLIENT ? 'client' : 'staff'}.${id}.body`,
  placement: 'end',
  ...extra,
});

// Staff and client share the engine and not the words. A hidden or not-ready rail item never becomes a step.
export const WELCOME_STEPS: readonly TourStepDef[] = [
  step('welcome', STAFF, { placement: undefined }),
  step('clients', STAFF, { target: 'rail.clients', nav: 'clients', area: 'agency' }),
  step('connections', STAFF, {
    target: 'rail.connections',
    nav: 'connections',
    area: 'agency',
    route: 'connections',
  }),
  step('integrations', STAFF, {
    target: 'integrations.connect',
    fallback: 'rail.integrations',
    nav: 'integrations',
    area: 'project',
    route: 'integrations',
  }),
  step('leads', STAFF, { target: 'rail.leads', nav: 'leads', area: 'project', route: 'leads' }),
  step('pipeline', STAFF, {
    target: 'rail.pipeline',
    nav: 'pipeline',
    area: 'project',
    route: 'pipeline',
  }),
  step('reports', STAFF, {
    target: 'rail.reports',
    nav: 'reports',
    area: 'project',
    route: 'reports',
  }),
  step('team', SUPER, { target: 'rail.team', nav: 'team', area: 'agency', route: 'team' }),
  step('finish', STAFF, { placement: undefined }),
  step('welcome', CLIENT, { placement: undefined }),
  step('overview', CLIENT, {
    target: 'rail.overview',
    nav: 'overview',
    area: 'project',
    route: 'overview',
  }),
  step('leads', CLIENT, {
    target: 'leads.mark',
    fallback: 'rail.leads',
    nav: 'leads',
    area: 'project',
    route: 'leads',
  }),
  step('inbox', CLIENT, { target: 'rail.inbox', nav: 'inbox', area: 'project', route: 'inbox' }),
  step('integrations', CLIENT, {
    target: 'rail.integrations',
    nav: 'integrations',
    area: 'project',
    route: 'integrations',
  }),
  step('reports', CLIENT, {
    target: 'rail.reports',
    nav: 'reports',
    area: 'project',
    route: 'reports',
  }),
  step('finish', CLIENT, { placement: undefined }),
];

function navShows(role: Role, area: 'agency' | 'project', key: RouteKey): boolean {
  return visibleNav(role, area).some((group) => group.items.some((item) => item.key === key));
}

/** Steps this person can actually see. A project step is dropped until they have a project. */
export function welcomeSteps(role: Role, hasProject: boolean): TourStepDef[] {
  return WELCOME_STEPS.filter((item) => {
    if (!item.roles.includes(role)) return false;
    if (item.area === 'project' && !hasProject) return false;
    if (item.nav && item.area && !navShows(role, item.area, item.nav)) return false;
    return true;
  });
}

/** Where a step should be open. Agency routes need no project; project routes use the open one, else the first. */
export function stepHref(
  item: TourStepDef,
  projectId: string | null,
  projectIds: readonly string[],
): string | null {
  if (!item.route) return null;
  if (item.area !== 'project') return routePath(item.route);
  const id = projectId ?? projectIds[0];
  if (!id) return null;
  return routePath(item.route, id);
}

/** An email link to a lead or a conversation. The tour waits for the next visit home. */
export function isArrivalLink(pathname: string, search: string): boolean {
  if (/(?:^|[?&])lead=/.test(search)) return true;
  return /\/p\/[^/]+\/(?:leads|inbox)(?:\/|$)/.test(pathname);
}

/** Overview for everyone, and the clients home for staff. */
export function isTourHome(pathname: string, role: Role): boolean {
  if (/\/overview$/.test(pathname)) return true;
  return role !== 'client' && (pathname === '/clients' || pathname.endsWith('/clients'));
}

export type TourPhase = { mode: 'off' } | { mode: 'deferred' } | { mode: 'run'; step: number };

/**
 * Whether the tour should show on this paint. `null` tours means the read failed: stay quiet.
 * A finished row at the current version stays finished. An older version starts again.
 */
export function openingPhase(
  tours: TourState[] | null,
  pathname: string,
  search: string,
): TourPhase {
  if (tours === null) return { mode: 'off' };
  const row = tours.find((item) => item.tourId === WELCOME_ID);
  const fresh = row === undefined || row.version < WELCOME_VERSION;
  const resume =
    row !== undefined && row.version === WELCOME_VERSION && row.status === 'in_progress';
  if (!fresh && !resume) return { mode: 'off' };
  if (isArrivalLink(pathname, search)) return { mode: 'deferred' };
  return { mode: 'run', step: resume && row ? row.stepIndex : 0 };
}
