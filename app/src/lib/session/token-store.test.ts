import { describe, expect, it } from 'vitest';
import {
  createMemoryTokenStore,
  createSecureTokenStore,
  type SecureStorage,
  TOKEN_KEY,
} from './token-store.ts';

describe('memory token store', () => {
  it('holds a token until cleared', async () => {
    const store = createMemoryTokenStore();
    expect(await store.get()).toBeNull();
    await store.set('abc');
    expect(await store.get()).toBe('abc');
    await store.clear();
    expect(await store.get()).toBeNull();
  });
});

describe('secure token store', () => {
  const fake = () => {
    const data = new Map<string, string>();
    const storage: SecureStorage = {
      getItemAsync: async (k) => data.get(k) ?? null,
      setItemAsync: async (k, v) => void data.set(k, v),
      deleteItemAsync: async (k) => void data.delete(k),
    };
    return { data, storage };
  };

  it('keeps exactly one entry, under one key, and removes it on clear', async () => {
    const { data, storage } = fake();
    const store = createSecureTokenStore(storage);
    await store.set('t1');
    await store.set('t2');
    expect([...data.keys()]).toEqual([TOKEN_KEY]);
    expect(await store.get()).toBe('t2');
    await store.clear();
    expect(data.size).toBe(0);
    expect(await store.get()).toBeNull();
  });
});
