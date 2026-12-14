import * as SecureStore from 'expo-secure-store';
import { createSecureTokenStore } from './token-store.ts';

// Keychain (iOS) / Keystore (Android). Readable only while the phone is unlocked, never backed up or moved to
// another device. Nothing else is written to disk.
export const secureTokenStore = createSecureTokenStore({
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
});
