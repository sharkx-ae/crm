import { describe, expect, it } from 'vitest';
import { isOffline } from './offline.ts';

describe('isOffline', () => {
  it('is offline only when the phone has no connection at all', () => {
    expect(isOffline({ isConnected: false })).toBe(true);
    expect(isOffline({ isConnected: false, isInternetReachable: false })).toBe(true);
  });

  it('never offline on a guess: unknown, or "internet not reachable" on a connected hotspot or VPN', () => {
    expect(isOffline({})).toBe(false);
    expect(isOffline({ isConnected: true })).toBe(false);
    expect(isOffline({ isConnected: true, isInternetReachable: true })).toBe(false);
    expect(isOffline({ isConnected: true, isInternetReachable: false })).toBe(false);
  });
});
