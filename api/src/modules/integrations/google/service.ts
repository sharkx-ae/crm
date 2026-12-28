import { and, asc, eq, isNull, like, not } from 'drizzle-orm';
import { z } from 'zod';
import type { HubPlatform, LeadFormsResponse } from '../../../contracts/hub.ts';
import { can } from '../../../contracts/session.ts';
import { randomToken, sha256 } from '../../../lib/crypto/index.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, withSystem, withTenant } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { ingestLead } from '../../leads/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { storeWebhook } from '../../webhooks/index.ts';
import { webhookEvents } from '../../webhooks/schema.ts';
import type { AdapterLog, WebhookEvent } from '../_shared/adapter.ts';
import { healthOfExpiry, quietHealth, worstOf } from '../_shared/health.ts';
import { parseJsonExact } from '../_shared/http.ts';
import { addLeadForms, touchLastData } from '../_shared/leads.ts';
import {
  type CallbackResult,
  type ConnectConfig,
  type ConnectReason,
  callbackFail,
  callbackOk,
  redirectUriOf,
} from '../connect/config.ts';
import { signState, verifyState } from '../connect/state.ts';
import { ensureIntegration, findIntegration, getToken, putToken } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { accountEmail, authUrl, exchangeCode, GoogleError, refreshAccessToken } from './oauth.ts';

// F6 · Google lead forms: connect (OAuth), the webhook key, the receiver and the processor.
// See docs/specs/F5-F6-technical-plan.md §5. ⚑ Payload field names follow Google's lead form webhook docs; the
// recorded shapes are in tests/fixtures/google.

type Log = AdapterLog;
const fail = (reason: ConnectReason): never => {
  throw new AppError('INTEGRATION_ERROR', { details: { reason } });
};

/** One lead_forms row per connection holds the webhook key's hash: the public lookup is by key alone (no project yet). */
const KEY_PREFIX = 'gk:';
export const keyRowId = (key: string): string => `${KEY_PREFIX}${sha256(key)}`;
/**
 * Google form ids are stored as `google:<id>`: `lead_forms.external_form_id` is unique across clients and platforms, so a
 * key holder can never claim an id that belongs to a Meta form (or the other way round).
 */
export const googleFormId = (id: string): string => `google:${id}`;
export const KEY_REF = 'webhook-key';
export const OAUTH_REF = 'oauth';
/** Short-lived access token cached by the conversion sender; cleared on reconnect. */
const ACCESS_REF = 'oauth_access';

export const webhookUrl = (cfg: ConnectConfig): string => `${cfg.apiUrl}/webhooks/google`;

// ---- 1. connect -----------------------------------------------------------------------------------------------------

export async function googleStart(
  session: ResolvedSession,
  projectId: string,
  cfg: ConnectConfig,
): Promise<{ integrationId: string; oauthUrl: string }> {
  if (!cfg.google || !cfg.ring) return fail('not_configured');
  const row = await withSystem(projectId, (tx) =>
    ensureIntegration(tx, projectId, 'google', 'fixture'),
  );
  const state = signState(
    cfg.stateSecret,
    { projectId, userId: session.userId, platform: 'google' },
    Date.now(),
    cfg.stateChannel,
  );
  return {
    integrationId: row.id,
    oauthUrl: authUrl(cfg.google, redirectUriOf(cfg, 'google'), state),
  };
}

/** The OAuth callback: returns the web URL to send the browser to. A failure is `?error=<reason>`, nothing stored. */
export async function googleCallback(
  cfg: ConnectConfig,
  session: ResolvedSession,
  q: { code?: string | undefined; state?: string | undefined; error?: string | undefined },
  log: Log,
): Promise<CallbackResult> {
  const claim = q.state
    ? verifyState(cfg.stateSecret, q.state, 'google', Date.now(), cfg.stateChannel)
    : null;
  if (!claim || claim.userId !== session.userId) return callbackFail(null, 'denied');
  const { projectId, userId } = claim;
  if (!can(session, 'integration.manage', projectId)) return callbackFail(null, 'denied');
  if (q.error || !q.code) return callbackFail(projectId, 'denied');
  if (!cfg.google || !cfg.ring) return callbackFail(projectId, 'not_configured');
  const ring = cfg.ring;

  try {
    const grant = await exchangeCode(cfg.google, q.code, redirectUriOf(cfg, 'google'));
    const email = await accountEmail(grant.accessToken);
    const key = randomToken();

    await withSystem(projectId, async (tx) => {
      const integration = await ensureIntegration(tx, projectId, 'google', 'fixture');
      const reconnect = integration.status !== 'not_connected';
      const customer = integration.accountLabel?.split(' · ')[1];
      await putToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: OAUTH_REF,
        value: grant.refreshToken,
        expiresAt: null,
      });
      // Drop any short-lived access token from a previous account so conversions do not reuse it.
      await tx
        .delete(integrationTokens)
        .where(
          and(
            eq(integrationTokens.integrationId, integration.id),
            eq(integrationTokens.accountRef, ACCESS_REF),
          ),
        );
      // A new key every connect and reconnect: the old one stops working at once.
      await putToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: KEY_REF,
        value: key,
        expiresAt: null,
      });
      await tx
        .delete(leadForms)
        .where(
          and(
            eq(leadForms.integrationId, integration.id),
            like(leadForms.externalFormId, `${KEY_PREFIX}%`),
          ),
        );
      await tx.insert(leadForms).values({
        projectId,
        integrationId: integration.id,
        externalFormId: keyRowId(key),
        name: 'Webhook key',
        mapping: {},
      });
      await tx
        .update(integrations)
        .set({
          status: 'connected',
          accountLabel: customer ? `${email} · ${customer}` : email,
          note: null,
          updatedAt: new Date(),
        })
        .where(eq(integrations.id, integration.id));
      await audit(tx, {
        actor: { kind: 'user', id: userId },
        action: reconnect ? 'integration.reconnected' : 'integration.connected',
        projectId,
        entity: 'integration',
        entityId: integration.id,
        meta: { platform: 'google', reconnect },
      });
      await emitChange(tx, 'health', projectId, integration.id);
    });
    return callbackOk(projectId);
  } catch (err) {
    const reason: ConnectReason =
      err instanceof GoogleError && err.kind !== 'unavailable'
        ? 'code_expired'
        : 'google_unavailable';
    log.warn({ route: 'oauth.google.callback', reason }, 'google connect failed');
    return callbackFail(projectId, reason);
  }
}

// ---- 2. account and key ---------------------------------------------------------------------------------------------

/** Google has no pick-list without the Ads API (decision D-G1): the person types the Ads customer id. */
export async function googleSaveAccount(
  session: ResolvedSession,
  projectId: string,
  ids: string[],
): Promise<void> {
  const customer = (ids[0] ?? '').replaceAll('-', '').trim();
  if (ids.length !== 1 || !/^\d{10}$/.test(customer)) return fail('invalid_customer');
  await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'google');
    if (!integration || integration.status === 'not_connected') throw new AppError('NOT_FOUND');
    const email = integration.accountLabel?.split(' · ')[0] ?? '';
    await tx
      .update(integrations)
      .set({ accountLabel: `${email} · ${customer}`, updatedAt: new Date() })
      .where(eq(integrations.id, integration.id));
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.choices_saved',
      projectId,
      entity: 'integration',
      entityId: integration.id,
      meta: { platform: 'google', account: 1 },
    });
  });
}

/** The one URL and key a client pastes into each Google lead form. Shown again on every visit of the step. */
export async function googleWebhookInfo(
  projectId: string,
  cfg: ConnectConfig,
): Promise<{ url: string; key: string }> {
  if (!cfg.ring) return fail('not_configured');
  const ring = cfg.ring;
  const key = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'google');
    if (!integration || integration.status === 'not_connected') return null;
    return getToken(tx, ring, { projectId, integrationId: integration.id, accountRef: KEY_REF });
  });
  if (!key) throw new AppError('NOT_FOUND');
  return { url: webhookUrl(cfg), key: key.value };
}

/** The forms this client has connected (Meta and Google share the shape); the key row is never listed. */
export async function listConnectedForms(
  session: ResolvedSession,
  projectId: string,
  platform: HubPlatform,
): Promise<LeadFormsResponse> {
  return withTenant(session, async (tx) => {
    const rows = await tx
      .select({ id: leadForms.id, name: leadForms.name, mapping: leadForms.mapping })
      .from(leadForms)
      .innerJoin(integrations, eq(integrations.id, leadForms.integrationId))
      .where(
        and(
          eq(leadForms.projectId, projectId),
          eq(integrations.platform, platform),
          not(like(leadForms.externalFormId, `${KEY_PREFIX}%`)),
        ),
      )
      .orderBy(asc(leadForms.createdAt));
    return { forms: rows };
  });
}

// ---- 3. webhook receiver and processor ---------------------------------------------------------------------------------

const webhookBody = z.object({ google_key: z.string().min(1).max(256) }).passthrough();

export type AcceptedGoogle = { id: string; duplicate: boolean; processed: boolean };

/**
 * Verify the key, then store the raw event (the key itself is removed from the stored copy), BEFORE any processing.
 * Returns null for a missing or wrong key: the route answers 401 and nothing is stored.
 */
export async function acceptGoogleWebhook(raw: Buffer): Promise<AcceptedGoogle | null> {
  let body: unknown;
  try {
    body = parseJsonExact(raw.toString('utf8'));
  } catch {
    return null;
  }
  const parsed = webhookBody.safeParse(body);
  if (!parsed.success) return null;
  const { google_key: key, ...payload } = parsed.data;
  const route = await withSystem(null, async (tx) => {
    const [row] = await tx
      .select({ projectId: leadForms.projectId })
      .from(leadForms)
      .where(eq(leadForms.externalFormId, keyRowId(key)));
    return row;
  });
  if (!route) return null;
  const stored = await storeWebhook('google', raw, payload);
  // Also for a duplicate: if an earlier attempt stored the row and stopped before this step, the retry repairs it.
  await withSystem(null, (tx) =>
    tx
      .update(webhookEvents)
      .set({ projectId: route.projectId })
      .where(and(eq(webhookEvents.id, stored.id), isNull(webhookEvents.projectId))),
  );
  return stored;
}

const googleLead = z.object({
  lead_id: z.string().min(1),
  form_id: z.union([z.string(), z.number()]).transform(String),
  campaign_id: z.union([z.string(), z.number()]).transform(String).optional(),
  gcl_id: z.string().optional(),
  is_test: z.boolean().optional(),
  /** ISO-8601 submit time from the lead-form webhook. Absent on older payloads. */
  lead_submit_time: z.string().optional(),
  user_column_data: z
    .array(
      z.object({
        column_id: z.string().optional(),
        column_name: z.string().optional(),
        string_value: z.string().default(''),
      }),
    )
    .default([]),
});

const targetOf = (columnId: string | undefined): 'name' | 'email' | 'phone' | 'custom' =>
  columnId === 'FULL_NAME'
    ? 'name'
    : columnId === 'EMAIL'
      ? 'email'
      : columnId === 'PHONE_NUMBER'
        ? 'phone'
        : 'custom';

/** The lead's own submit time when Google sent one, otherwise the moment we accepted it. */
export function googleReceivedAt(submitTime: string | undefined, now = new Date()): string {
  const ms = submitTime ? Date.parse(submitTime) : Number.NaN;
  return new Date(Number.isFinite(ms) ? ms : now.getTime()).toISOString();
}

/** One stored delivery → one lead. The form is created on its first lead (no Ads API to list it), with a default mapping. */
export async function processGoogleLead(event: {
  payload: unknown;
  projectId: string | null;
}): Promise<{ ingested: boolean; reason?: string }> {
  if (!event.projectId) throw new AppError('NOT_FOUND');
  const projectId = event.projectId;
  const lead = googleLead.parse(event.payload);
  const formKey = googleFormId(lead.form_id);
  const columns = lead.user_column_data
    .map((c) => ({
      key: c.column_name ?? c.column_id ?? '',
      id: c.column_id,
      value: c.string_value,
    }))
    .filter((c) => c.key !== '');

  const integrationId = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'google');
    if (!integration) return null;
    const [form] = await tx.select().from(leadForms).where(eq(leadForms.externalFormId, formKey));
    if (!form) {
      const added = await addLeadForms(tx, {
        projectId,
        integrationId: integration.id,
        forms: [
          {
            externalFormId: formKey,
            name: `Google form ${lead.form_id.slice(-4)}`,
            mapping: Object.fromEntries(columns.map((c) => [c.key, targetOf(c.id)])),
          },
        ],
      });
      // Another client holds this id (hidden from here by RLS): permanent, so recorded and not retried.
      if (added === 'form_taken') return 'form_taken' as const;
    } else if (form.integrationId === integration.id) {
      // New questions since the last lead are added as custom answers; saved choices are never overwritten.
      const added = columns.filter((c) => !(c.key in form.mapping));
      if (added.length > 0) {
        await tx
          .update(leadForms)
          .set({
            mapping: {
              ...form.mapping,
              ...Object.fromEntries(added.map((c) => [c.key, targetOf(c.id)])),
            },
          })
          .where(eq(leadForms.id, form.id));
      }
    }
    return integration.id;
  });
  if (!integrationId) return { ingested: false, reason: 'no_integration' };
  if (integrationId === 'form_taken') return { ingested: false, reason: 'form_taken' };

  const answers: Record<string, string> = {};
  for (const c of columns) if (c.value.trim() !== '') answers[c.key] = c.value;
  await ingestLead({
    projectId,
    source: 'google',
    externalId: lead.lead_id,
    formId: formKey,
    ...(lead.campaign_id ? { campaign: lead.campaign_id } : {}),
    answers,
    ...(lead.gcl_id ? { attribution: { gclid: lead.gcl_id } } : {}),
    receivedAt: googleReceivedAt(lead.lead_submit_time),
    isTest: lead.is_test === true,
  });
  await touchLastData(projectId, integrationId);
  return { ingested: true };
}

/** The adapter's webhook entry: the note for the row's `error` column. */
export async function googleProcessEvent(event: WebhookEvent): Promise<{ note: string | null }> {
  const out = await processGoogleLead(event);
  return { note: out.ingested ? null : (out.reason ?? 'no_integration') };
}

// ---- 4. health --------------------------------------------------------------------------------------------------------

type GoogleHealth = {
  status: 'not_connected' | 'connected' | 'needs_attention' | 'broken';
  note: string | null;
};

/** Database only (safe every 5 minutes). A stored `google_access` break stays until a live probe clears it. */
async function readGoogle(
  projectId: string,
  integrationId: string,
  now: Date,
  sticky: boolean,
): Promise<GoogleHealth> {
  return withSystem(projectId, async (tx) => {
    const [integration] = await tx
      .select()
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    if (!integration || integration.status === 'not_connected') {
      return { status: 'not_connected', note: null };
    }
    if (sticky && integration.status === 'broken' && integration.note === 'google_access') {
      return { status: 'broken', note: 'google_access' };
    }
    // Only the long-lived refresh token (`oauth`) drives expiry health. A short-lived
    // `oauth_access` cache (conversion sender) must not flip a healthy connection to broken.
    const [tok] = await tx
      .select({ expiresAt: integrationTokens.expiresAt })
      .from(integrationTokens)
      .where(
        and(
          eq(integrationTokens.integrationId, integrationId),
          eq(integrationTokens.accountRef, OAUTH_REF),
        ),
      );
    if (!tok) return { status: 'not_connected', note: null };
    return worstOf<GoogleHealth>([
      healthOfExpiry(tok.expiresAt, now),
      quietHealth(integration.lastDataAt, integration.createdAt, now),
    ]);
  });
}

/** The health F14a's job writes on the 5-minute pass. No call to Google. */
export async function googleHealth(
  projectId: string,
  integrationId: string,
  _cfg: ConnectConfig,
  now = new Date(),
): Promise<GoogleHealth> {
  return readGoogle(projectId, integrationId, now, true);
}

/**
 * The token probe, about once an hour, and only in live mode. A revoked grant is `broken`; Google being down
 * leaves the stored state. Fixture mode (Test mode) skips the probe and returns the database read.
 */
export async function googleRefresh(
  projectId: string,
  integrationId: string,
  cfg: ConnectConfig,
  now = new Date(),
): Promise<GoogleHealth> {
  const stored = await readGoogle(projectId, integrationId, now, true);
  if (!cfg.google || !cfg.ring) return stored;
  const ring = cfg.ring;
  const google = cfg.google;
  const state = await withSystem(projectId, async (tx) => {
    const [integration] = await tx
      .select()
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    if (integration?.mode !== 'live') return null;
    const token = await getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF });
    return token ? { integration, token } : null;
  });
  if (!state?.token) return stored;
  try {
    await refreshAccessToken(google, state.token.value);
  } catch (err) {
    if (err instanceof GoogleError && err.kind === 'unavailable') {
      return { status: state.integration.status, note: state.integration.note };
    }
    return { status: 'broken', note: 'google_access' };
  }
  return readGoogle(projectId, integrationId, now, false);
}
