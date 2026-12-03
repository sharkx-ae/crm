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

const RANK = { broken: 0, needs_attention: 1, not_connected: 2, connected: 3 } as const;

/** The worst of several health results (broken before needs_attention before not_connected before connected). */
export function worstOf<T extends { status: keyof typeof RANK }>(candidates: T[]): T {
  const first = candidates[0];
  if (!first) throw new Error('worstOf needs at least one result');
  return candidates.reduce((a, b) => (RANK[b.status] < RANK[a.status] ? b : a), first);
}
