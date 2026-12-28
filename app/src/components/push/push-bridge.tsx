import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { loadNotifications, pushPossible, reRegister } from '../../lib/push/device.ts';
import { pushState } from '../../lib/push/push-state.ts';
import { projectOfPush, routeForPush } from '../../lib/push/route-for-push.ts';
import { createSettled } from '../../lib/push/when-settled.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useSession } from '../../lib/session/session-context.tsx';

// Mounted once under the session: registers this phone for push at each launch when the person already allowed it,
// and opens the screen a tapped notification is about (also when the tap is what started the app). The payload holds
// a kind and ids only, and routeForPush refuses anything that is not a UUID. In Expo Go, or a build with no EAS
// project id, nothing here loads the notifications module at all.
export function PushBridge() {
  const router = useRouter();
  const { state, api } = useSession();
  const project = useProject();
  // The newest project state, so a tap never re-subscribes the listener below. A tap that starts the app arrives while
  // the client project list is still loading: it waits for the list and is then handled (M23-17).
  const settled = useRef(createSettled<typeof project>((p) => p.status !== 'loading')).current;
  settled.set(project);
  const signedIn = state.status === 'signedIn';
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (signedIn) void reRegister(api).catch(() => undefined); // push is optional: never block the app
  }, [signedIn, api]);

  // However the session ended, by sign-out or by itself (M23-09).
  useEffect(() => {
    if (!signedIn) pushState.set(null);
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn || !pushPossible()) return;
    let live = true;
    let stop: (() => void) | undefined;
    const open = async (response: {
      notification: { request: { identifier: string; content: { data?: unknown } } };
    }) => {
      const id = response.notification.request.identifier;
      if (handled.current === id) return;
      handled.current = id;
      const data = response.notification.request.content.data as never;
      const target = routeForPush(data);
      // The notification can belong to a client project that is not the open one: show that one first (M10 S8).
      const projectId = projectOfPush(data);
      // A client project made after sign-in is not in the list yet: the list is asked for again first, and nothing opens
      // for a project that did not become the chosen one (M23-17).
      if (projectId) {
        const list = await settled.wait();
        if (list.status !== 'ready' || !(await list.open(projectId))) {
          router.navigate('/overview');
          return;
        }
      }
      if (target.pathname === '/inbox' || target.pathname === '/overview') {
        router.navigate(target.pathname);
      } else {
        router.push(target);
      }
    };
    loadNotifications()
      .then((N) => {
        if (!live) return;
        const last = N.getLastNotificationResponse();
        if (last) void open(last);
        const sub = N.addNotificationResponseReceivedListener((r) => void open(r));
        stop = () => sub.remove();
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop?.();
    };
  }, [signedIn, router, settled]);

  return null;
}
