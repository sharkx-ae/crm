import { expect, it, vi } from 'vitest';
import { reRegister } from './device.ts';
import { pushState } from './push-state.ts';

vi.mock('./flag.ts', () => ({ PUSH_ENABLED: true }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { eas: { projectId: 'p' } } } },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));
vi.mock('../session/secure-token-store.ts', () => ({
  securePushOffStore: { get: async () => null },
}));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  getPermissionsAsync: async () => ({ status: 'granted' }),
  getExpoPushTokenAsync: async () => ({ data: 'token' }),
}));

// The phone's side, with the native module replaced: a registration still under way when the person signs out does not
// make push look switched on for the next one (M23-09).
it('keeps the token of a registration, but not when the session ended before its answer', async () => {
  await reRegister({ registerDevice: async () => undefined, removeDevice: async () => undefined });
  expect(pushState.get()).toBe('token');
  pushState.set(null);
  await reRegister({
    registerDevice: async () => pushState.set(null), // the sign-out comes first
    removeDevice: async () => undefined,
  });
  expect(pushState.get()).toBeNull();
});
