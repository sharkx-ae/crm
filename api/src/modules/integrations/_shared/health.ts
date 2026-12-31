// F9a: the health rules every adapter shares (moved from meta/service.ts and google/service.ts, unchanged).

/** Days before expiry at which the connection asks for attention (the PRD asks for at least 5 days of warning). */
export const EXPIRY_WARN_DAYS = 7;

/** Days without a lead after which a connected account asks for attention (D-G3 default). */
export const QUIET_DAYS = 14;

/** Pure: the health a token with this expiry deserves. */
export function healthOfExpiry(
  expiresAt: Date | null,
  now: Date,
): { status: 'connected' | 'needs_attention' | 'broken'; note: string | null } {
  if (!expiresAt) return { status: 'connected', note: null };
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return { status: 'broken', note: 'token_expired' };
  const days = Math.ceil(ms / 86_400_000);
  return days <= EXPIRY_WARN_DAYS
    ? { status: 'needs_attention', note: `expires_in_${days}_days` }
    : { status: 'connected', note: null };
}

/** Pure: a connection with no lead for `days` days (counted from the last lead, else from when it was created). */
export function quietHealth(
  lastDataAt: Date | null,
  createdAt: Date,
  now: Date,
  days: number = QUIET_DAYS,
): { status: 'connected' | 'needs_attention'; note: string | null } {
  const since = lastDataAt ?? createdAt;
  return now.getTime() - since.getTime() > days * 86_400_000
    ? { status: 'needs_attention', note: `no_leads_${days}_days` }
    : { status: 'connected', note: null };
}

/**
 * Pure: the note `quietHealth` writes, for any number of days (R20 S3). A quiet campaign is not a fault: it shows on the
 * card and in the bell, and is never emailed.
 */
export function isQuietNote(note: string | null | undefined): boolean {
  return /^no_leads_\d+_days$/.test(note ?? '');
}

const RANK = { broken: 0, needs_attention: 1, not_connected: 2, connected: 3 } as const;

// "No leads" comes after every other needs-attention reason, so it never hides a real one.
const rankOf = (r: { status: keyof typeof RANK; note?: string | null }): number =>
  RANK[r.status] + (r.status === 'needs_attention' && isQuietNote(r.note) ? 0.5 : 0);

/**
 * The worst of several health results (broken before needs_attention before not_connected before connected). Among equals
 * the first wins, except that "no leads" comes last.
 */
export function worstOf<T extends { status: keyof typeof RANK; note?: string | null }>(
  candidates: T[],
): T {
  const first = candidates[0];
  if (!first) throw new Error('worstOf needs at least one result');
  return candidates.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a), first);
}
