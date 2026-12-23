import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { securePushOffStore } from '../session/secure-token-store.ts';
import { pushState } from './push-state.ts';
import type { PushStatus } from './status.ts';

// The phone's side of push (M4.2): ask permission, get the Expo push token, register it with the api, remove it.
// The token is kept in memory only (push-state.ts). Everything that decides what the screen says is in status.ts and
// is tested; this file is the thin part that talks to the native module, and needs a real phone to be checked.
type Api = {
  registerDevice: (token: string, platform: 'ios' | 'android') => Promise<unknown>;
  removeDevice: (token: string) => Promise<unknown>;
};

/** Expo Go on Android cannot receive a push since SDK 53; a build with the project's credentials can. */
const inExpoGo = () => Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const projectId = (): string | undefined =>
  (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
  Constants.easConfig?.projectId;

/** True when this build could receive a push at all. */
export const pushPossible = (): boolean =>
  !(Platform.OS === 'android' && inExpoGo()) && Boolean(projectId());

export async function currentStatus(): Promise<PushStatus> {
  if (!pushPossible()) return 'unavailable';
  const perm = await Notifications.getPermissionsAsync();
  if (perm.status === 'denied' && !perm.canAskAgain) return 'denied';
  if (perm.status === 'granted' && pushState.get()) return 'on';
  return 'off';
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'YAN CRM',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

async function register(api: Api): Promise<void> {
  await ensureChannel();
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
  await api.registerDevice(data, Platform.OS === 'ios' ? 'ios' : 'android');
  pushState.set(data);
}

/** The person turns notifications on: ask permission (once), then register this phone. */
export async function enablePush(api: Api): Promise<PushStatus> {
  if (!pushPossible()) return 'unavailable';
  await securePushOffStore.clear();
  let perm = await Notifications.getPermissionsAsync();
  if (perm.status !== 'granted') perm = await Notifications.requestPermissionsAsync();
  if (perm.status !== 'granted') return perm.canAskAgain ? 'off' : 'denied';
  await register(api);
  return 'on';
}

/** At each launch with a session: if the person already allowed it and did not turn it off, register again. */
export async function reRegister(api: Api): Promise<void> {
  if (!pushPossible() || (await securePushOffStore.get())) return;
  const perm = await Notifications.getPermissionsAsync();
  if (perm.status === 'granted') await register(api);
}

/** The person turns notifications off here: the api forgets this phone. */
export async function disablePush(api: Api): Promise<PushStatus> {
  const token = pushState.get();
  if (token) await api.removeDevice(token); // if this fails nothing has changed and the person can try again
  pushState.set(null);
  await securePushOffStore.set('1');
  return currentStatus();
}

// While the app is open a push still shows as a banner: a new lead should not wait until the app is closed.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
