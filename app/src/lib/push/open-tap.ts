import { latestGate } from '../data/latest-gate.ts';
import { pushState } from './push-state.ts';
import { type PushData, type PushTarget, projectOfPush, routeForPush } from './route-for-push.ts';
import { createSettled } from './when-settled.ts';

// What happens with a tapped notification. A tap can be what starts the app: two things are then not there yet, and the
// tap waits for both.
//   the start page   it and the sign-in screens send a signed-in person to Overview: a screen opened before that is
//                    replaced by Overview (M23-44)
//   the client project list   without it no project can be chosen (M23-17)
export type TapProjects =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; open: (id: string, isCurrent?: () => boolean) => Promise<boolean> };

export type TapRouter = {
  navigate: (to: '/inbox' | '/overview') => void;
  push: (to: Exclude<PushTarget, { pathname: '/inbox' | '/overview' }>) => void;
};

/** Has the start page, or the sign-in, handed over to the app's own screens? */
export const pastStartPage = (pathname: string) =>
  !['', '/', '/sign-in', '/code', '/forgot-password'].includes(pathname);

export function createTapOpener() {
  const screen = createSettled<string>(pastStartPage);
  const projects = createSettled<TapProjects>((p) => p.status !== 'loading');
  // Only the newest tap opens, and none that was made before the session ended.
  const taps = latestGate();
  return {
    /** The screen shown now and the state of the project list, at every change. */
    see(pathname: string, list: TapProjects) {
      screen.set(pathname);
      projects.set(list);
    },
    /** The session ended, by sign-out or by itself. */
    signedOut() {
      taps.next();
      pushState.set(null);
    },
    async open(data: PushData | null | undefined, router: TapRouter): Promise<void> {
      const ticket = taps.next();
      const current = () => taps.isLatest(ticket);
      await screen.wait();
      if (!current()) return;
      // The notification can belong to a client project that is not the open one: show that one first (M10 S8).
      const projectId = projectOfPush(data);
      if (projectId) {
        const list = await projects.wait();
        if (!current()) return;
        // A client project made after sign-in is not in the list yet: the list is asked for again first, and nothing
        // opens for a project that did not become the chosen one (M23-17).
        const opened = list.status === 'ready' && (await list.open(projectId, current));
        if (!current()) return;
        if (!opened) {
          router.navigate('/overview');
          return;
        }
      }
      const target = routeForPush(data);
      if (target.pathname === '/inbox' || target.pathname === '/overview') {
        router.navigate(target.pathname);
      } else {
        router.push(target as Exclude<PushTarget, { pathname: '/inbox' | '/overview' }>);
      }
    },
  };
}
