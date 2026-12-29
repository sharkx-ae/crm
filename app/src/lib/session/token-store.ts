// Where the session token lives. The only things the app keeps on the device (M0 decision 5): in Keychain /
// Keystore through expo-secure-store (secure-token-store.ts), the session token, the trusted-device token, the
// "notifications off" flag and the chosen theme. Everything else stays in memory.
export type TokenStore = {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
};

export function createMemoryTokenStore(initial: string | null = null): TokenStore {
  let token = initial;
  return {
    get: async () => token,
    set: async (t) => {
      token = t;
    },
    clear: async () => {
      token = null;
    },
  };
}

/** The slice of expo-secure-store the app uses, so the store can be tested without a device. */
export type SecureStorage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export const TOKEN_KEY = 'yan.session';
/** The trusted-device token of this phone: it only replaces the emailed code, never the password. */
export const DEVICE_KEY = 'yan.device';
/** "Notifications off on this phone" (M4.4): a flag, never the token or anything about a message. Without it the next launch would register the phone again. */
export const PUSH_OFF_KEY = 'yan.push.off';
/** Light or Dark (M24 S1): the phone's choice, kept through sign-out. Not a secret. */
export const THEME_KEY = 'yan.theme';

export function createSecureTokenStore(
  storage: SecureStorage,
  key: string = TOKEN_KEY,
): TokenStore {
  return {
    get: () => storage.getItemAsync(key),
    set: (t) => storage.setItemAsync(key, t),
    clear: () => storage.deleteItemAsync(key),
  };
}
