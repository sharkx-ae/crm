import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { reRegister } from '../../lib/push/device.ts';
import { routeForPush } from '../../lib/push/route-for-push.ts';
import { useSession } from '../../lib/session/session-context.tsx';

// Mounted once under the session: registers this phone for push at each launch when the person already allowed it,
// and opens the screen a tapped notification is about (also when the tap is what started the app). The payload holds
// a kind and ids only, and routeForPush refuses anything that is not a UUID.
export function PushBridge() {
  const router = useRouter();
  const { state, api } = useSession();
  const signedIn = state.status === 'signedIn';
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (signedIn) void reRegister(api).catch(() => undefined); // push is optional: never block the app
  }, [signedIn, api]);

  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!signedIn || !last) return;
    const id = last.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const target = routeForPush(last.notification.request.content.data);
    if (target.pathname === '/inbox' || target.pathname === '/overview') {
      router.navigate(target.pathname);
    } else {
      router.push(target);
    }
  }, [signedIn, last, router]);

  return null;
}
