import { describe, expect, it } from 'vitest';
import { isOffline } from './offline.ts';

describe('isOffline', () => {
  it('is offline when the phone says it has no connection or no internet', () => {
    expect(isOffline({ isConnected: false })).toBe(true);
    expect(isOffline({ isConnected: true, isInternetReachable: false })).toBe(true);
  });

  it('unknown is not offline: the banner never appears on a guess', () => {
    expect(isOffline({})).toBe(false);
    expect(isOffline({ isConnected: true })).toBe(false);
    expect(isOffline({ isConnected: true, isInternetReachable: true })).toBe(false);
  });
});
