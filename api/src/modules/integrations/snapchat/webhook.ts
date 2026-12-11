import { eq } from 'drizzle-orm';
import { hmacSha256, type Keyring, safeEqual } from '../../../lib/crypto/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { type StoredWebhook, storeWebhook } from '../../webhooks/index.ts';
import { parseJsonExact } from '../_shared/http.ts';
import { getToken } from '../connect/store.ts';

// F9b · Snapchat lead webhook. House order: verify the signature → store the raw event → (the route queues it) → 200.
// Nothing is stored for a request whose signature does not check out.
//
// Snap's Lead Generation guide (Optional Message Authentication):
//   header `t`         unix timestamp
//   header `Signature` hex HMAC-SHA256 of `t + "." + raw UTF-8 body`, key = the `hmacSecret` from webhook create
// The published Go sample's expected hex does not match the body as printed (the JSON is line-wrapped on the page).
// The algorithm in that sample is what we implement. ⚑11 Retry timing is not in the guide.
//
// The secret is chosen from `form_id` in the body, then checked. That id is not trusted until the signature matches:
// the signature covers the whole body, including `form_id`, and we verify with that form's own secret. We never try
// another form's secret. The guide also says the secret is the same for every webhook on one ad account; we still
// store and check the value returned for this form, so a form we have not subscribed cannot be verified with a
// sibling form's copy.

/** Fastify lowercases header names. Snap's guide calls this the Signature header. */
export const SIGNATURE_HEADER = 'signature';
/** Fastify lowercases header names. Snap's guide calls this the `t` header. */
export const TIMESTAMP_HEADER = 't';

/** `integration_tokens.account_ref` for one form's sealed signing secret. */
export const webhookRef = (formId: string): string => `snap_wh:${formId}`;

/**
 * Used only when the form row is missing, so the token lookup still runs. `withSystem(null)` hides every
 * token row, and this id is not a project.
 */
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

export const FORM_PREFIX = 'snapchat:';

/**
 * ⚑9 Snap's webhook example and the dummy body from `GET /v1/lead_gen/integrations/{id}/test` have no test flag.
 * A delivery that includes this boolean as true is stored as a test lead. Otherwise the lead is real.
 */
export const TEST_LEAD_FIELD = 'is_test';

/** Snap's `t` header is a unix timestamp. Anything that is not all digits is refused. No freshness window: ⚑11. */
const TIMESTAMP = /^\d+$/;

/**
 * Not a credential. When this form has no sealed secret, one HMAC is still computed with this key so that
 * "no secret" and "bad signature" take the same path. It never accepts a delivery.
 */
const UNSIGNED_KEY = 'snapchat-webhook-unsigned';

export function verifySnapchatSignature(
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  raw: Buffer,
): boolean {
  if (!timestamp || !TIMESTAMP.test(timestamp) || !signature) return false;
  const expected = hmacSha256(secret, `${timestamp}.${raw.toString('utf8')}`).toString('hex');
  return safeEqual(signature.trim().toLowerCase(), expected);
}

/** For tests: the Signature header a delivery with these bytes would carry. */
export function signSnapchatBody(
  secret: string,
  raw: Buffer | string,
  timestamp = String(Math.floor(Date.now() / 1000)),
): { signature: string; timestamp: string } {
  const body = typeof raw === 'string' ? raw : raw.toString('utf8');
  return {
    timestamp,
    signature: hmacSha256(secret, `${timestamp}.${body}`).toString('hex'),
  };
}

/**
 * The sealed secret for this form, from the one `lead_forms` row `snapchat:<form id>`. No row means no secret:
 * projects are not scanned, and another form's secret is never tried. A 16-digit unquoted `form_id` may already
 * have been rewritten to a string by `parseJsonExact`; only that form's secret is opened.
 *
 * The token read always runs, including when the form is unknown. Skipping it made "unknown form" cheaper than
 * "no secret" or "bad signature". An unknown form is read under `withSystem(null)`, which matches no token row.
 */
export async function signingSecret(ring: Keyring, formId: string): Promise<string | null> {
  const owner = await withSystem(null, async (tx) => {
    const [row] = await tx
      .select({ projectId: leadForms.projectId, integrationId: leadForms.integrationId })
      .from(leadForms)
      .where(eq(leadForms.externalFormId, `${FORM_PREFIX}${formId}`));
    return row ?? null;
  });
  const projectId = owner?.projectId ?? null;
  const opened = await withSystem(projectId, (tx) =>
    getToken(tx, ring, {
      projectId: projectId ?? MISSING_ID,
      integrationId: owner?.integrationId ?? MISSING_ID,
      accountRef: webhookRef(formId),
    }),
  );
  if (!owner) return null;
  return opened?.value ?? null;
}

/**
 * Verify, then store the raw event. Returns null when the signature cannot be checked (missing, wrong, unknown form,
 * or a body that is not a JSON object): the route answers 401 and nothing is stored.
 */
export async function acceptSnapchatWebhook(
  raw: Buffer,
  signature: string | undefined,
  timestamp: string | undefined,
  ring: Keyring,
): Promise<StoredWebhook | null> {
  let body: unknown;
  try {
    body = parseJsonExact(raw.toString('utf8'));
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const formId = (body as { form_id?: unknown }).form_id;
  if (typeof formId !== 'string' || formId.length < 1 || formId.length > 80) return null;
  const secret = await signingSecret(ring, formId);
  // No sealed secret still runs one HMAC (against a fixed dummy key) and then refuses, same as a bad signature.
  const signed = verifySnapchatSignature(secret ?? UNSIGNED_KEY, timestamp, signature, raw);
  if (!secret || !signed) return null;
  return storeWebhook('snapchat', raw, body);
}
