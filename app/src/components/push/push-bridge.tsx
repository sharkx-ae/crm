import { usePathname, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { loadNotifications, pushPossible, reRegister } from '../../lib/push/device.ts';
import { createTapOpener } from '../../lib/push/open-tap.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useSession } from '../../lib/session/session-context.tsx';

// Mounted once under the session: registers this phone for push at each launch when the person already allowed it,
// and opens the screen a tapped notification is about (also when the tap is what started the app). The payload holds
// a kind and ids only, and routeForPush refuses anything that is not a UUID. In Expo Go, or a build with no EAS
// project id, nothing here loads the notifications module at all.
export function PushBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const { state, api } = useSession();
  const project = useProject();
  // One for the life of the app, told about every change, so a tap never re-subscribes the listener below (open-tap.ts).
  const opener = useRef(createTapOpener()).current;
  opener.see(pathname, project);
  const signedIn = state.status === 'signedIn';
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (signedIn) void reRegister(api).catch(() => undefined); // push is optional: never block the app
  }, [signedIn, api]);

  // However the session ended, by sign-out or by itself (M23-09).
  useEffect(() => {
    if (!signedIn) opener.signedOut();
  }, [signedIn, opener]);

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
      void opener.open(response.notification.request.content.data as never, router);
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
  }, [signedIn, router, opener]);

  return null;
}
