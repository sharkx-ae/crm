const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What to say about an open invite link: a message key under `team.invite` and the number it needs. */
export type InviteExpiry =
  | { expired: false; key: 'left.soon' | 'left.hours'; n: number }
  | { expired: true; key: 'ago.soon' | 'ago.hours' | 'ago.days' | 'noLink'; n: number };

/** `at` is `inviteExpiresAt` from the api; null means the person is invited but has no link that works. */
export function inviteExpiry(at: string | null, now: Date): InviteExpiry {
  if (!at) return { expired: true, key: 'noLink', n: 0 };
  const left = new Date(at).getTime() - now.getTime();
  if (left > 0) {
    return left < HOUR
      ? { expired: false, key: 'left.soon', n: 0 }
      : { expired: false, key: 'left.hours', n: Math.round(left / HOUR) };
  }
  const ago = -left;
  if (ago < HOUR) return { expired: true, key: 'ago.soon', n: 0 };
  if (ago < DAY) return { expired: true, key: 'ago.hours', n: Math.floor(ago / HOUR) };
  return { expired: true, key: 'ago.days', n: Math.floor(ago / DAY) };
}
