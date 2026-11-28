import { describe, expect, it } from 'vitest';
import { receivedAtOf } from '../meta/service.ts';
import { STATE_TTL_MS, signState, verifyState } from './state.ts';

const SECRET = 'test-internal-token-0123456789abcdef-test';
const claim = {
  projectId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  platform: 'meta' as const,
};

describe('oauth state', () => {
  it('round-trips for the platform it was signed for', () => {
    const s = signState(SECRET, claim);
    expect(verifyState(SECRET, s, 'meta')).toEqual(claim);
  });

  it('refuses another platform, another secret, a tampered body, an expired one and garbage', () => {
    const now = Date.now();
    const s = signState(SECRET, claim, now);
    expect(verifyState(SECRET, s, 'google')).toBeNull();
    expect(verifyState('another-secret-another-secret-0000', s, 'meta')).toBeNull();
    const [payload, sig] = s.split('.') as [string, string];
    const forged = Buffer.from(
      JSON.stringify({
        p: '33333333-3333-4333-8333-333333333333',
        u: claim.userId,
        k: 'meta',
        e: now + 1e6,
      }),
    ).toString('base64url');
    expect(verifyState(SECRET, `${forged}.${sig}`, 'meta')).toBeNull();
    expect(verifyState(SECRET, `${payload}.x`, 'meta')).toBeNull();
    expect(verifyState(SECRET, s, 'meta', now + STATE_TTL_MS + 1)).toBeNull();
    expect(verifyState(SECRET, 'abc', 'meta')).toBeNull();
    expect(verifyState(SECRET, `${s}.extra`, 'meta')).toBeNull();
  });
});

describe('receivedAtOf (Meta created_time)', () => {
  it("reads Meta's +0000 offset and writes UTC", () => {
    expect(receivedAtOf('2026-11-28T10:00:00+0000', undefined)).toBe('2026-11-28T10:00:00.000Z');
  });
  it('falls back to the webhook time, then to now', () => {
    expect(receivedAtOf(null, 1795860000)).toBe(new Date(1795860000 * 1000).toISOString());
    expect(receivedAtOf('garbage', undefined)).toMatch(/Z$/);
  });
});
