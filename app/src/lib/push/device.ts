import Constants, { ExecutionEnvironment } from 'expo-constants';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
import { securePushOffStore } from '../session/secure-token-store.ts';
import { PUSH_ENABLED } from './flag.ts';
import { pushState } from './push-state.ts';
import type { PushStatus } from './status.ts';

// The phone's side of push (M4.2): ask permission, get the Expo push token, register it with the api, remove it.
// The token is kept in memory only (push-state.ts). Everything that decides what the screen says is in status.ts and
// is tested; this file is the thin part that talks to the native module, and needs a real phone to be checked.
//
// expo-notifications is loaded only when a push is possible, never at start-up: in Expo Go it is not supported and
// importing it crashes the whole app ("Cannot read property 'EventEmitter' of undefined"). A development or release
// build loads it on first use.
type Api = {
  registerDevice: (token: string, platform: 'ios' | 'android') => Promise<unknown>;
  removeDevice: (token: string) => Promise<unknown>;
};
export type Notifications = typeof NotificationsModule;

/** Expo Go cannot receive a push (Android since SDK 53) and does not carry the module: this build is not one that can. */
const inExpoGo = () => Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const projectId = (): string | undefined =>
  (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
  Constants.easConfig?.projectId;

/** True when push is switched on (flag.ts) and this build could receive one: not Expo Go, and an EAS project id is set. */
export const pushPossible = (): boolean => PUSH_ENABLED && !inExpoGo() && Boolean(projectId());

let loading: Promise<Notifications> | null = null;
/** The module, loaded once. Call only after `pushPossible()`. */
export function loadNotifications(): Promise<Notifications> {
  loading ??= import('expo-notifications').then((N) => {
    // While the app is open a push still shows as a banner: a new lead should not wait until the app is closed.
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    return N;
  });
  return loading;
}

export async function currentStatus(): Promise<PushStatus> {
  if (!pushPossible()) return 'unavailable';
  const N = await loadNotifications();
  const perm = await N.getPermissionsAsync();
  if (perm.status === 'denied' && !perm.canAskAgain) return 'denied';
  if (perm.status === 'granted' && pushState.get()) return 'on';
  return 'off';
}

async function register(N: Notifications, api: Api): Promise<void> {
  if (Platform.OS === 'android') {
    await N.setNotificationChannelAsync('default', {
      name: 'YAN CRM',
      importance: N.AndroidImportance.DEFAULT,
    });
  }
  const mark = pushState.mark();
  const { data } = await N.getExpoPushTokenAsync({ projectId: projectId() });
  await api.registerDevice(data, Platform.OS === 'ios' ? 'ios' : 'android');
  pushState.setSince(mark, data);
}

/** The person turns notifications on: ask permission (once), then register this phone. */
export async function enablePush(api: Api): Promise<PushStatus> {
  if (!pushPossible()) return 'unavailable';
  await securePushOffStore.clear();
  const N = await loadNotifications();
  let perm = await N.getPermissionsAsync();
  if (perm.status !== 'granted') perm = await N.requestPermissionsAsync();
  if (perm.status !== 'granted') return perm.canAskAgain ? 'off' : 'denied';
  await register(N, api);
  return 'on';
}

/** At each launch with a session: if the person already allowed it and did not turn it off, register again. */
export async function reRegister(api: Api): Promise<void> {
  if (!pushPossible() || (await securePushOffStore.get())) return;
  const N = await loadNotifications();
  const perm = await N.getPermissionsAsync();
  if (perm.status === 'granted') await register(N, api);
}

/** The person turns notifications off here: the api forgets this phone. */
export async function disablePush(api: Api): Promise<PushStatus> {
  const token = pushState.get();
  if (token) await api.removeDevice(token); // if this fails nothing has changed and the person can try again
  pushState.set(null);
  await securePushOffStore.set('1');
  return currentStatus();
}
