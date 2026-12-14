// Where the session token lives. The only thing the app keeps on the device (M0 decision 5): in Keychain /
// Keystore through expo-secure-store (secure-token-store.ts). Everything else stays in memory.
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

export function createSecureTokenStore(storage: SecureStorage): TokenStore {
  return {
    get: () => storage.getItemAsync(TOKEN_KEY),
    set: (t) => storage.setItemAsync(TOKEN_KEY, t),
    clear: () => storage.deleteItemAsync(TOKEN_KEY),
  };
}
