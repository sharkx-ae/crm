import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
  createSecureTokenStore,
  DEVICE_KEY,
  PUSH_OFF_KEY,
  type SecureStorage,
  THEME_KEY,
} from './token-store.ts';

// Keychain (iOS) / Keystore (Android). Readable only while the phone is unlocked, never backed up or moved to
// another device. The session token, the trusted-device token, the push-off flag and the theme are all the app writes
// to disk.
const native: SecureStorage = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
};

// A browser has no Keychain: the web preview (development only) keeps the token in memory for the page's life.
const memory = new Map<string, string>();
const web: SecureStorage = {
  getItemAsync: async (key) => memory.get(key) ?? null,
  setItemAsync: async (key, value) => void memory.set(key, value),
  deleteItemAsync: async (key) => void memory.delete(key),
};

// A keystore that fails (a locked or reset device) must not blank the app: reading says "no session" and the person
// signs in again; writing keeps the session in memory for this run.
const guarded = (inner: SecureStorage): SecureStorage => ({
  getItemAsync: (key) => inner.getItemAsync(key).catch(() => null),
  setItemAsync: (key, value) => inner.setItemAsync(key, value).catch(() => undefined),
  deleteItemAsync: (key) => inner.deleteItemAsync(key).catch(() => undefined),
});

const storage = guarded(Platform.OS === 'web' ? web : native);

export const secureTokenStore = createSecureTokenStore(storage);
export const secureDeviceStore = createSecureTokenStore(storage, DEVICE_KEY);
export const securePushOffStore = createSecureTokenStore(storage, PUSH_OFF_KEY);
export const secureThemeStore = createSecureTokenStore(storage, THEME_KEY);
