import { hmacSha256, safeEqual } from '../../../lib/crypto/index.ts';
import type { TiktokEnv } from '../../../lib/env.ts';
import { type StoredWebhook, storeWebhook } from '../../webhooks/index.ts';
import { parseJsonExact } from '../_shared/http.ts';

// F9a · TikTok's lead webhook receiver. House order: verify the signature → store the raw event → (the route queues it) → 200.
// Nothing is stored for a request whose signature does not check out.

/**
 * ⚑2 Lead subscriptions (Subscribe to leads) document the JSON body and do not document a signature header.
 * `TikTok-Signature: t=<unix>,s=<hex>` with HMAC-SHA256 over `<t>.<raw body>` and the app secret is the scheme on
 * TikTok for Developers webhooks, a different product, and that page leaves any timestamp tolerance to the receiver.
 * This check stays fail-closed on that scheme: a missing or bad signature stores nothing. It is not treated as
 * confirmed for Marketing API lead deliveries until a real one shows the header name. The processor does not read
 * lead content from the body either way. Replay of the same bytes is one stored row; the same lead id is one person.
 * A tolerance window is not applied: the lead page does not define one, and a tight window would drop a later retry.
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
  // `changes` is the lead's answers. The raw row does not need them: the dedupe key is the hash of `raw`
  // (storeWebhook), and the processor reads only the lead id and the form id. Same bytes stay one row.
  const stored = await storeWebhook('tiktok', raw, withoutChanges(body));
  return stored;
}

/** Drop every `changes` key. Other fields stay, so the stored row can still be routed. */
function withoutChanges(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutChanges);
  if (typeof value !== 'object' || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'changes') continue;
    out[key] = withoutChanges(child);
  }
  return out;
}
