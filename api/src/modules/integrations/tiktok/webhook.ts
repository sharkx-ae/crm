import { hmacSha256, safeEqual } from '../../../lib/crypto/index.ts';
import type { TiktokEnv } from '../../../lib/env.ts';
import { type StoredWebhook, storeWebhook } from '../../webhooks/index.ts';
import { parseJsonExact } from '../_shared/http.ts';

// F9a · TikTok's lead webhook receiver. House order: verify the signature → store the raw event → (the route queues it) → 200.
// Nothing is stored for a request whose signature does not check out.

/**
 * ⚑2 The signature header and how it is computed are NOT confirmed against a real delivery. Assumed: a header named
 * `tiktok-signature` holding `t=<unix seconds>,s=<hex>`, where `s` is HMAC-SHA256 with the app secret over `<t>.<raw body>`.
 * Only this function and these constants change when a real one differs. Until it is confirmed the processor never
 * trusts lead content from the body (it re-reads the lead from the API, D9), so a forged delivery cannot inject a lead.
 */
export const SIGNATURE_HEADER = 'tiktok-signature';

export function verifyTiktokSignature(
  secret: string,
  header: string | undefined,
  raw: Buffer,
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(',').map((p) => {
      const i = p.indexOf('=');
      return i < 0 ? [p.trim(), ''] : [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const { t, s } = parts as { t?: string; s?: string };
  if (!t || !s) return false;
  const expected = hmacSha256(secret, `${t}.${raw.toString('utf8')}`).toString('hex');
  return safeEqual(s.toLowerCase(), expected);
}

/** For tests and local tools: the header a delivery with these bytes would carry (⚑2 format). */
export function signTiktokBody(
  secret: string,
  raw: Buffer | string,
  t = Math.floor(Date.now() / 1000),
): string {
  const body = typeof raw === 'string' ? raw : raw.toString('utf8');
  return `t=${t},s=${hmacSha256(secret, `${t}.${body}`).toString('hex')}`;
}

/**
 * Verify, then store the raw event. Returns null for a bad signature, or a body that is not a JSON object: the route
 * answers 401 and nothing is stored.
 */
export async function acceptTiktokWebhook(
  raw: Buffer,
  header: string | undefined,
  app: TiktokEnv,
): Promise<StoredWebhook | null> {
  if (!verifyTiktokSignature(app.appSecret, header, raw)) return null;
  let body: unknown;
  try {
    body = parseJsonExact(raw.toString('utf8'));
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const stored = await storeWebhook('tiktok', raw, body);
  return stored;
}
