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
  leads: (formId: string) => `lead_generation_forms/${encodeURIComponent(formId)}/leads`,
} as const;

const PAGE = 100;
/** One run reads at most this many pages of one form's leads. */
export const MAX_PAGES = 50;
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

// ---- leads -----------------------------------------------------------------------------------------------------------

const rawLead = z.object({
  id,
  form_id: id.optional(),
  created_at: z.string().optional(),
  campaign_id: id.optional(),
  campaign_name: z.string().optional(),
  ad_id: id.optional(),
  /** ⚑6 How a test lead is marked. */
  is_test: z.boolean().optional(),
  fields: z.array(z.object({ name: z.string(), value: z.string().default('') })).default([]),
});
const leadPage = z.object({
  leads: z.array(z.object({ lead: rawLead })).default([]),
  paging: z.object({ next_link: z.string().url().optional() }).default({}),
});

export type SnapchatLead = {
  id: string;
  formId: string;
  createdAt: string | null;
  campaign: string | null;
  adId: string | null;
  isTest: boolean;
  fields: { name: string; value: string }[];
};

const isoOf = (s: string | undefined): string | null => {
  const ms = s ? Date.parse(s) : Number.NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/**
 * Leads of one form submitted inside the window, following `paging.next_link` (at most MAX_PAGES pages). `truncated` is
 * true when there was still a next page after the last one allowed: the caller must not treat the window as read.
 */
export async function listLeads(
  token: string,
  formId: string,
  window: { from: Date; to: Date },
): Promise<{ leads: SnapchatLead[]; truncated: boolean }> {
  const out: SnapchatLead[] = [];
  let url: string | null =
    `${API_BASE}${PATHS.leads(formId)}?start_time=${encodeURIComponent(window.from.toISOString())}` +
    `&end_time=${encodeURIComponent(window.to.toISOString())}&limit=${PAGE}`;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const d: z.infer<typeof leadPage> = await get(leadPage, url, token);
    for (const { lead } of d.leads) {
      out.push({
        id: lead.id,
        formId: lead.form_id ?? formId,
        createdAt: isoOf(lead.created_at),
        campaign: lead.campaign_name ?? lead.campaign_id ?? null,
        adId: lead.ad_id ?? null,
        isTest: lead.is_test === true,
        fields: lead.fields,
      });
    }
    const rawNext = d.paging.next_link;
    const next = nextLinkOf(rawNext);
    // A next page we will not follow is not "the end". Treating it as the end moves the cursor
    // past leads that were never read.
    if (rawNext && !next) return { leads: out, truncated: true };
    url = next;
  }
  return { leads: out, truncated: url !== null };
}

/** A next link must stay on Snapchat's own API host: the bearer token is never sent anywhere else. */
function nextLinkOf(link: string | undefined): string | null {
  if (!link) return null;
  try {
    return new URL(link).origin === new URL(API_BASE).origin ? link : null;
  } catch {
    return null;
  }
}
