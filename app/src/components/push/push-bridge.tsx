import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { loadNotifications, pushPossible, reRegister } from '../../lib/push/device.ts';
import { projectOfPush, routeForPush } from '../../lib/push/route-for-push.ts';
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
  // The newest `select`, kept in a ref so a tap never re-subscribes the listener below.
  const selectProject = useRef<(id: string) => void>(() => undefined);
  selectProject.current = project.status === 'ready' ? project.select : () => undefined;
  const signedIn = state.status === 'signedIn';
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (signedIn) void reRegister(api).catch(() => undefined); // push is optional: never block the app
  }, [signedIn, api]);

  useEffect(() => {
    if (!signedIn || !pushPossible()) return;
    let live = true;
    let stop: (() => void) | undefined;
    const open = (response: {
      notification: { request: { identifier: string; content: { data?: unknown } } };
    }) => {
      const id = response.notification.request.identifier;
      if (handled.current === id) return;
      handled.current = id;
      const data = response.notification.request.content.data as never;
      const target = routeForPush(data);
      // The notification can belong to a client project that is not the open one: show that one first (M10 S8).
      const projectId = projectOfPush(data);
      if (projectId) selectProject.current(projectId);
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
        if (last) open(last);
        const sub = N.addNotificationResponseReceivedListener(open);
        stop = () => sub.remove();
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop?.();
    };
  }, [signedIn, router]);

  return null;
}
