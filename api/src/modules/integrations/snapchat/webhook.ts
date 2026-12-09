import { and, eq } from 'drizzle-orm';
import { hmacSha256, type Keyring, safeEqual } from '../../../lib/crypto/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { projects } from '../../projects/schema.ts';
import { type StoredWebhook, storeWebhook } from '../../webhooks/index.ts';
import { parseJsonExact } from '../_shared/http.ts';
import { getToken } from '../connect/store.ts';
import { integrations } from '../hub/schema.ts';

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

export const FORM_PREFIX = 'snapchat:';

/**
 * ⚑9 Snap's webhook example and the dummy body from `GET /v1/lead_gen/integrations/{id}/test` have no test flag.
 * A delivery that includes this boolean as true is stored as a test lead. Otherwise the lead is real.
 */
export const TEST_LEAD_FIELD = 'is_test';

export function verifySnapchatSignature(
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  raw: Buffer,
): boolean {
  if (!timestamp || !signature) return false;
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
 * The sealed secret for this form. A connected form is read from `lead_forms` (visible before the project is known).
 * A form row that was removed keeps its secret, so a later delivery can still be verified and then skipped: the
 * projects are scanned only in that case.
 */
export async function signingSecret(ring: Keyring, formId: string): Promise<string | null> {
  const ref = webhookRef(formId);
  const owner = await withSystem(null, async (tx) => {
    const [row] = await tx
      .select({ projectId: leadForms.projectId, integrationId: leadForms.integrationId })
      .from(leadForms)
      .where(eq(leadForms.externalFormId, `${FORM_PREFIX}${formId}`));
    return row;
  });
  const open = (projectId: string, integrationId: string) =>
    withSystem(projectId, async (tx) => {
      const t = await getToken(tx, ring, { projectId, integrationId, accountRef: ref });
      return t?.value ?? null;
    });
  if (owner) return open(owner.projectId, owner.integrationId);

  const clients = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  for (const { id: projectId } of clients) {
    const secret = await withSystem(projectId, async (tx) => {
      const [integration] = await tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'snapchat')));
      if (!integration) return null;
      const t = await getToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: ref,
      });
      return t?.value ?? null;
    });
    if (secret) return secret;
  }
  return null;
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
  if (!secret || !verifySnapchatSignature(secret, timestamp, signature, raw)) return null;
  return storeWebhook('snapchat', raw, body);
}
