import { z } from 'zod';
import type { SnapchatEnv } from '../../../lib/env.ts';
import { fromHttp, LeadApiError } from '../_shared/api-error.ts';
import { fetcher, jsonFetch } from '../_shared/http.ts';

// F9b · Snapchat Marketing API over `fetch`. Same rules as the other clients: a bounded timeout, Zod down to the fields we
// use, and an error with no URL, token, header or body. See docs/specs/F9b-technical-plan.md §4.
//
// EVERYTHING marked ⚑ is NOT confirmed against a real Snapchat app (no credentials yet). It is a named constant or one
// small schema so that confirming it is a one-line change. The fixtures in tests/fixtures/snapchat say
// `"_shape": "docs, not recorded"` until a real payload replaces them.

export const AUTH_PORTAL = 'https://accounts.snapchat.com/login/oauth2/authorize';
export const TOKEN_URL = 'https://accounts.snapchat.com/login/oauth2/access_token';
export const API_BASE = 'https://adsapi.snapchat.com/v1/';
export const SCOPE = 'snapchat-marketing-api';
/** ⚑3 Paths under API_BASE. */
export const PATHS = {
  organizations: 'me/organizations',
  forms: (accountId: string) => `adaccounts/${encodeURIComponent(accountId)}/lead_generation_forms`,
  /** Documented: one public webhook per lead form. The response carries that form's `hmacSecret`. */
  webhookCreate: 'lead_gen/integrations/public_webhook',
  webhookList: (formId: string) => `lead_gen/forms/${encodeURIComponent(formId)}/integrations`,
  webhookDelete: (integrationId: string) =>
    `lead_gen/integrations/${encodeURIComponent(integrationId)}`,
} as const;

const PAGE = 100;
/**
 * Confirmed in Snap's Measurement guide (Create Lead Gen Report): lead data is not kept for more than 30 days.
 * There is no synchronous list-leads call. The report is an async CSV with no lead id and a date truncated to
 * midnight, so it cannot dedupe a missed webhook. The old `lead_generation_forms/{id}/leads` path is not in the
 * Lead Generation guide and is not called.
 */
export const LEAD_RETENTION_DAYS = 30;
/** The access token lives 30 minutes: it is renewed when less than this is left. */
export const RENEW_BEFORE_MS = 60_000;

const net = fetcher();
/** Tests stub the network with fixtures; `undefined` restores the real `fetch`. */
export const setSnapchatFetch = net.set;

const id = z.union([z.string().min(1), z.number()]).transform(String);

async function get<T extends z.ZodType>(
  schema: T,
  url: string,
  token: string,
): Promise<z.infer<T>> {
  return jsonFetch(
    schema,
    url,
    { method: 'GET', headers: { accept: 'application/json', authorization: `Bearer ${token}` } },
    fromHttp,
    { fetch: net.fetch },
  );
}

// ---- sign in and renewal ---------------------------------------------------------------------------------------------

/** The page the person is sent to. `state` is our signed claim; nothing else is trusted on return. */
export function authUrl(app: SnapchatEnv, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    state,
  });
  return `${AUTH_PORTAL}?${q.toString()}`;
}

const tokenData = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  /** Seconds. Snapchat's is 1800. */
  expires_in: z.number().positive().optional(),
});
export type SnapchatGrant = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
};

async function tokenCall(form: Record<string, string>, now: Date): Promise<SnapchatGrant> {
  const d = await jsonFetch(
    tokenData,
    TOKEN_URL,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(form).toString(),
    },
    fromHttp,
    { fetch: net.fetch },
  );
  return {
    accessToken: d.access_token,
    refreshToken: d.refresh_token ?? null,
    expiresAt: d.expires_in ? now.getTime() + d.expires_in * 1000 : null,
  };
}

/** The `code` Snapchat returned → an access token and a refresh token (the secret travels in the POST body only). */
export const exchangeCode = (
  app: SnapchatEnv,
  redirectUri: string,
  code: string,
  now: Date = new Date(),
): Promise<SnapchatGrant> =>
  tokenCall(
    {
      grant_type: 'authorization_code',
      code,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: redirectUri,
    },
    now,
  );

/**
 * A new access token from the refresh token. A refusal here means the refresh token itself is no good (revoked, expired):
 * that is `auth` (Reconnect), never a plain rejection.
 */
export async function renewToken(
  app: SnapchatEnv,
  refreshToken: string,
  now: Date = new Date(),
): Promise<SnapchatGrant> {
  try {
    return await tokenCall(
      {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: app.clientId,
        client_secret: app.clientSecret,
      },
      now,
    );
  } catch (err) {
    if (err instanceof LeadApiError && err.kind === 'rejected')
      throw new LeadApiError('auth', err.status);
    throw err;
  }
}

// ---- ad accounts and forms -------------------------------------------------------------------------------------------

const organizations = z.object({
  organizations: z
    .array(
      z.object({
        organization: z.object({
          id: id.optional(),
          name: z.string().default(''),
          ad_accounts: z.array(z.object({ id, name: z.string().default('') })).default([]),
        }),
      }),
    )
    .default([]),
});

export type SnapchatAccount = { id: string; name: string };

/**
 * ⚑8 The ad accounts this token can use, across the person's organizations. A person who is not an Organization Admin sees
 * none (or is refused with a 403, which comes up as `permission`): the connect says so.
 */
export async function listAccounts(token: string): Promise<SnapchatAccount[]> {
  const d = await get(
    organizations,
    `${API_BASE}${PATHS.organizations}?with_ad_accounts=true`,
    token,
  );
  const seen = new Map<string, SnapchatAccount>();
  for (const o of d.organizations) {
    for (const a of o.organization.ad_accounts) seen.set(a.id, { id: a.id, name: a.name });
  }
  return [...seen.values()];
}

const formQuestion = z.object({
  /** Documented name. `field_type` is the older fixture spelling, still accepted. */
  type: z.string().optional(),
  field_type: z.string().optional(),
  label: z.string().optional(),
  custom_form_field_properties: z.object({ description: z.string().optional() }).optional(),
});
const formList = z.object({
  lead_generation_forms: z
    .array(
      z.object({
        lead_generation_form: z.object({
          id,
          name: z.string().default(''),
          /** Documented list. `fields` is the older fixture spelling. */
          form_fields: z.array(formQuestion).optional(),
          fields: z.array(formQuestion).optional(),
        }),
      }),
    )
    .default([]),
});

export type SnapchatForm = {
  id: string;
  name: string;
  fields: { key: string; type: string | null }[];
};

/** The ad account's lead forms with their questions. First page: a client has a handful. */
export async function listForms(token: string, accountId: string): Promise<SnapchatForm[]> {
  const d = await get(formList, `${API_BASE}${PATHS.forms(accountId)}?limit=${PAGE}`, token);
  return d.lead_generation_forms.map(({ lead_generation_form: f }) => ({
    id: f.id,
    name: f.name,
    fields: (f.form_fields ?? f.fields ?? []).flatMap((q) => {
      const named = q.type ?? q.field_type;
      const type = named && named !== 'CUSTOM' ? named : null;
      const key = type ?? q.custom_form_field_properties?.description ?? q.label;
      return key ? [{ key, type }] : [];
    }),
  }));
}

// ---- lead webhook (one per form) ------------------------------------------------------------------------------------
// Snap's Lead Generation guide: POST /v1/lead_gen/integrations/public_webhook creates the webhook and returns
// `hmacSecret`. The request body is snake_case (the curl example); the response objects are camelCase (the same
// example). ⚑10 Other Marketing API responses are snake_case. Only this schema changes if a real response differs.
// Retry timing for a failed delivery is not in the guide.

const okStatus = (s: string | undefined): boolean =>
  s === undefined || s === '200' || s === 'SUCCESS';

function call<T extends z.ZodType>(
  schema: T,
  url: string,
  token: string,
  init: RequestInit,
): Promise<z.infer<T>> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  headers.set('authorization', `Bearer ${token}`);
  if (init.body) headers.set('content-type', 'application/json');
  return jsonFetch(schema, url, { ...init, headers }, fromHttp, { fetch: net.fetch });
}

const webhookRow = z.object({
  integrationId: z.string().min(1),
  genericWebhookHandlerInfo: z.object({ webhookUrl: z.string().optional() }).optional(),
});
const webhookList = z.object({
  partnerIntegrations: z.array(webhookRow).default([]),
});

export type SnapchatWebhook = { integrationId: string; webhookUrl: string | null };

/** The public webhooks already attached to one form. The secret is not in this response. */
export async function listFormWebhooks(token: string, formId: string): Promise<SnapchatWebhook[]> {
  const d = await call(
    webhookList,
    `${API_BASE}${PATHS.webhookList(formId)}?partner_type=PUBLIC_WEBHOOK`,
    token,
    { method: 'GET' },
  );
  return d.partnerIntegrations.map((row) => ({
    integrationId: row.integrationId,
    webhookUrl: row.genericWebhookHandlerInfo?.webhookUrl ?? null,
  }));
}

const createdWebhook = z.object({
  webhookIntegrations: z
    .array(
      z.object({
        subRequestStatus: z.string().optional(),
        webhookIntegration: z.object({
          integrationId: z.string().min(1),
          hmacSecret: z.string().min(1),
        }),
      }),
    )
    .min(1),
});

export type CreatedWebhook = { integrationId: string; hmacSecret: string };

/** Creates the form's webhook. The signing secret is only in this response. */
export async function createFormWebhook(
  token: string,
  formId: string,
  webhookUrl: string,
): Promise<CreatedWebhook> {
  const d = await call(createdWebhook, `${API_BASE}${PATHS.webhookCreate}`, token, {
    method: 'POST',
    body: JSON.stringify({
      webhook_integrations: [{ form_id: formId, webhook_url: webhookUrl }],
    }),
  });
  const row = d.webhookIntegrations[0];
  if (!row || !okStatus(row.subRequestStatus)) throw new LeadApiError('rejected', 200);
  return {
    integrationId: row.webhookIntegration.integrationId,
    hmacSecret: row.webhookIntegration.hmacSecret,
  };
}

/** Stops delivery for one webhook. Used only to replace a webhook that already points at us but whose secret we lost. */
export async function deleteFormWebhook(token: string, integrationId: string): Promise<void> {
  await call(
    z.object({ request_status: z.string().optional(), requestStatus: z.string().optional() }),
    `${API_BASE}${PATHS.webhookDelete(integrationId)}`,
    token,
    { method: 'DELETE' },
  );
}

export type WebhookEnsure = { secret: string | null } | { taken: true };

/**
 * Makes sure this form sends leads to `webhookUrl`. Returns the new secret to seal, null when the sealed secret is
 * still the one Snap is using, or `{ taken: true }` when some other address already owns the form's only webhook.
 * A foreign webhook is not deleted.
 */
export async function ensureFormWebhook(
  token: string,
  formId: string,
  webhookUrl: string,
  haveSecret: boolean,
): Promise<WebhookEnsure> {
  const existing = await listFormWebhooks(token, formId);
  const ours = existing.find((w) => w.webhookUrl === webhookUrl);
  const other = existing.find((w) => w.webhookUrl !== webhookUrl);
  if (other && !ours) return { taken: true };
  if (ours && haveSecret) return { secret: null };
  if (ours) await deleteFormWebhook(token, ours.integrationId);
  const created = await createFormWebhook(token, formId, webhookUrl);
  return { secret: created.hmacSecret };
}
