import { describe, expect, it } from 'vitest';
import { inviteExpiry } from './invite-expiry.ts';

const now = new Date('2026-12-25T12:00:00.000Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

describe('inviteExpiry', () => {
  it.each([
    [72 * 60, 'left.hours', 72],
    [72 * 60 - 1, 'left.hours', 72],
    [14 * 60, 'left.hours', 14],
    [60, 'left.hours', 1],
    [59, 'left.soon', 0],
  ])('%i minutes left', (minutes, key, n) => {
    expect(inviteExpiry(at(minutes), now)).toEqual({ expired: false, key, n });
  });

  it.each([
    [0, 'ago.soon', 0],
    [-59, 'ago.soon', 0],
    [-60, 'ago.hours', 1],
    [-23 * 60 - 59, 'ago.hours', 23],
    [-48 * 60, 'ago.days', 2],
  ])('expired %i minutes from now', (minutes, key, n) => {
    expect(inviteExpiry(at(minutes), now)).toEqual({ expired: true, key, n });
  });

  it('an invite with no working link counts as expired', () => {
    expect(inviteExpiry(null, now)).toEqual({ expired: true, key: 'noLink', n: 0 });
  });
});
