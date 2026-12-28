import { hmacSha256, safeEqual } from '../../../lib/crypto/index.ts';
import type { OauthPlatform } from '../_shared/adapter.ts';

// OAuth `state` (F5/F6 plan §3.3): an HMAC-signed, short-lived claim of who started the connect and for which client.
// Nothing is stored: the callback only trusts a state this server signed and that has not expired. The secret is the
// internal token, which never leaves api and web.
export const STATE_TTL_MS = 10 * 60 * 1000;

export type StateClaim = { projectId: string; userId: string; platform: OauthPlatform };

/**
 * Where a sign-in was started (M16 S2). A state is only good on the route of the same channel: a phone's state must never
 * pass the web's complete route, which is where the browser's cookie is the second lock.
 */
export type StateChannel = 'web' | 'mobile';
// Only a phone's state carries a mark, so a web state reads exactly as before, also one signed before a deploy. The web
// callback reads this mark (unsigned) to choose where to send the browser.
const MOBILE_MARK = 'm';

const mac = (secret: string, payload: string): string =>
  hmacSha256(secret, `oauth-state:${payload}`).toString('base64url');

export function signState(
  secret: string,
  claim: StateClaim,
  now = Date.now(),
  channel: StateChannel = 'web',
): string {
  const payload = Buffer.from(
    JSON.stringify({
      p: claim.projectId,
      u: claim.userId,
      k: claim.platform,
      e: now + STATE_TTL_MS,
      ...(channel === 'mobile' ? { c: MOBILE_MARK } : {}),
    }),
  ).toString('base64url');
  return `${payload}.${mac(secret, payload)}`;
}

/** The claim, or null for anything wrong: bad shape, bad signature, another platform, another channel, expired. No detail on purpose. */
export function verifyState(
  secret: string,
  raw: string,
  platform: StateClaim['platform'],
  now = Date.now(),
  channel: StateChannel = 'web',
): StateClaim | null {
  const [payload, sig, ...rest] = raw.split('.');
  if (!payload || !sig || rest.length > 0) return null;
  if (!safeEqual(sig, mac(secret, payload))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (d.k !== platform || typeof d.e !== 'number' || d.e < now) return null;
    if (d.c !== (channel === 'mobile' ? MOBILE_MARK : undefined)) return null;
    if (typeof d.p !== 'string' || typeof d.u !== 'string') return null;
    return { projectId: d.p, userId: d.u, platform };
  } catch {
    return null;
  }
}
