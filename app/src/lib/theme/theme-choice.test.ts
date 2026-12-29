import { describe, expect, it, vi } from 'vitest';
import {
  createMemoryTokenStore,
  createSecureTokenStore,
  THEME_KEY,
} from '../session/token-store.ts';
import { readTheme, THEME_READ_LIMIT_MS } from './theme-choice.ts';

describe('the theme kept on the phone (M24 S1)', () => {
  it('is Light when nothing is kept', async () => {
    await expect(readTheme(createMemoryTokenStore())).resolves.toBe('light');
  });

  it('is Light for a value it does not know', async () => {
    for (const kept of ['system', 'DARK', '', ' dark', 'true']) {
      await expect(readTheme(createMemoryTokenStore(kept))).resolves.toBe('light');
    }
  });

  it('is what was chosen, Light or Dark', async () => {
    await expect(readTheme(createMemoryTokenStore('light'))).resolves.toBe('light');
    await expect(readTheme(createMemoryTokenStore('dark'))).resolves.toBe('dark');
  });

  it('is Light when the keystore fails', async () => {
    const broken = createMemoryTokenStore('dark');
    await expect(
      readTheme({ ...broken, get: () => Promise.reject(new Error('locked')) }),
    ).resolves.toBe('light');
  });

  it('is Light when the keystore does not answer in time, so the app still starts', async () => {
    vi.useFakeTimers();
    const stuck = createMemoryTokenStore('dark');
    const read = readTheme({ ...stuck, get: () => new Promise<string | null>(() => undefined) });
    await vi.advanceTimersByTimeAsync(THEME_READ_LIMIT_MS);
    await expect(read).resolves.toBe('light');
    vi.useRealTimers();
  });

  it('is kept under its own key, so signing out leaves it', async () => {
    const written = new Map<string, string>();
    const storage = {
      getItemAsync: async (key: string) => written.get(key) ?? null,
      setItemAsync: async (key: string, value: string) => void written.set(key, value),
      deleteItemAsync: async (key: string) => void written.delete(key),
    };
    const theme = createSecureTokenStore(storage, THEME_KEY);
    await theme.set('dark');
    await createSecureTokenStore(storage).clear(); // sign-out clears the session
    await expect(readTheme(theme)).resolves.toBe('dark');
    expect([...written.keys()]).toEqual(['yan.theme']);
  });
});
