import { z } from 'zod';
import { base, bearer, call, type GraphConfig, withToken } from '../../whatsapp/graph.ts';

// Graph calls for Lead Ads (F5). Same rules as the WhatsApp client: `fetch` only, bounded timeouts, Zod down to the
// fields we use, `appsecret_proof` on token calls, and an error never carries a token, the secret, the URL or the body.
// ⚑ Field and scope names follow Meta's Lead Ads docs; recorded fixtures live in tests/fixtures/meta.

export {
  type GraphConfig,
  GraphError,
  setGraphFetch,
  setGraphTimeout,
} from '../../whatsapp/graph.ts';

/** The login dialog the person is sent to. `state` is our signed claim; nothing else is trusted on return.
 *  A Lead Ads configuration id replaces `scope`: the configuration holds the permissions, and the dialog must
 *  still return a code (`override_default_response_type`).
 */
export function loginUrl(
  c: GraphConfig,
  redirectUri: string,
  state: string,
  configId?: string,
): string {
  const q = new URLSearchParams({
    client_id: c.appId,
    redirect_uri: redirectUri,
    state,
    response_type: 'code',
    ...(configId
      ? { config_id: configId, override_default_response_type: 'true' }
      : { scope: 'pages_show_list,pages_manage_metadata,leads_retrieval,pages_read_engagement' }),
  });
  return `https://www.facebook.com/${c.graphVersion}/dialog/oauth?${q.toString()}`;
}

const tokenResponse = z.object({ access_token: z.string().min(1) });

/** code → short-lived user token, then → long-lived user token. The secret travels in a POST body, never a URL. */
export async function exchangeLoginCode(
  c: GraphConfig,
  code: string,
  redirectUri: string,
): Promise<string> {
  const form = (o: Record<string, string>) => ({
    method: 'POST' as const,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(o).toString(),
  });
  const short = await call(
    tokenResponse,
    `${base(c)}/oauth/access_token`,
    form({ client_id: c.appId, client_secret: c.appSecret, redirect_uri: redirectUri, code }),
  );
  const long = await call(
    tokenResponse,
    `${base(c)}/oauth/access_token`,
    form({
      grant_type: 'fb_exchange_token',
      client_id: c.appId,
      client_secret: c.appSecret,
      fb_exchange_token: short.access_token,
    }),
  );
  return long.access_token;
}

const pagesResponse = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string(), access_token: z.string().min(1) })),
});
export type GraphPage = { id: string; name: string; accessToken: string };

export async function listPages(c: GraphConfig, userToken: string): Promise<GraphPage[]> {
  const url = withToken(c, userToken, 'me/accounts', {
    fields: 'id,name,access_token',
    limit: '100',
  });
  const out = await call(pagesResponse, url, { method: 'GET', headers: bearer(userToken) });
  return out.data.map((p) => ({ id: p.id, name: p.name, accessToken: p.access_token }));
}

const debugResponse = z.object({
  data: z.object({
    is_valid: z.boolean(),
    expires_at: z.number().optional(),
    data_access_expires_at: z.number().optional(),
  }),
});
/** The earliest moment this token (or its data access) stops working, or null when Meta reports none. */
export async function tokenExpiry(
  c: GraphConfig,
  token: string,
): Promise<{ valid: boolean; expiresAt: Date | null }> {
  const url = `${base(c)}/debug_token?${new URLSearchParams({ input_token: token }).toString()}`;
  const out = await call(debugResponse, url, {
    method: 'GET',
    headers: bearer(`${c.appId}|${c.appSecret}`),
  });
  const times = [out.data.expires_at, out.data.data_access_expires_at].filter(
    (t): t is number => typeof t === 'number' && t > 0,
  );
  return {
    valid: out.data.is_valid,
    expiresAt: times.length > 0 ? new Date(Math.min(...times) * 1000) : null,
  };
}

const formsResponse = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string(), status: z.string().optional() })),
});
export type GraphForm = { id: string; name: string };

export async function listLeadForms(
  c: GraphConfig,
  pageToken: string,
  pageId: string,
): Promise<GraphForm[]> {
  const url = withToken(c, pageToken, `${encodeURIComponent(pageId)}/leadgen_forms`, {
    fields: 'id,name,status',
    limit: '100',
  });
  const out = await call(formsResponse, url, { method: 'GET', headers: bearer(pageToken) });
  return out.data
    .filter((f) => !f.status || f.status === 'ACTIVE')
    .map((f) => ({ id: f.id, name: f.name }));
}

const questionsResponse = z.object({
  questions: z
    .array(z.object({ key: z.string(), label: z.string().optional(), type: z.string().optional() }))
    .default([]),
});
export type GraphQuestion = { key: string; type: string | null };

export async function formQuestions(
  c: GraphConfig,
  pageToken: string,
  formId: string,
): Promise<GraphQuestion[]> {
  const url = withToken(c, pageToken, encodeURIComponent(formId), { fields: 'questions' });
  const out = await call(questionsResponse, url, { method: 'GET', headers: bearer(pageToken) });
  return out.questions.map((q) => ({ key: q.key, type: q.type ?? null }));
}

const successResponse = z.object({ success: z.boolean() });
/** Makes Meta call our webhook for this Page's leads. Idempotent. */
export async function subscribePage(
  c: GraphConfig,
  pageToken: string,
  pageId: string,
): Promise<boolean> {
  const url = withToken(c, pageToken, `${encodeURIComponent(pageId)}/subscribed_apps`, {
    subscribed_fields: 'leadgen',
  });
  const out = await call(successResponse, url, { method: 'POST', headers: bearer(pageToken) });
  return out.success;
}

/** L6: stops Meta sending this Page's leads to our webhook. Idempotent: a Page that is not subscribed answers success. */
export async function unsubscribePage(
  c: GraphConfig,
  pageToken: string,
  pageId: string,
): Promise<boolean> {
  const url = withToken(c, pageToken, `${encodeURIComponent(pageId)}/subscribed_apps`, {});
  const out = await call(successResponse, url, { method: 'DELETE', headers: bearer(pageToken) });
  return out.success;
}

const leadResponse = z.object({
  id: z.string(),
  created_time: z.string().optional(),
  ad_id: z.string().optional(),
  campaign_name: z.string().optional(),
  form_id: z.string().optional(),
  is_organic: z.boolean().optional(),
  field_data: z
    .array(z.object({ name: z.string(), values: z.array(z.string()).default([]) }))
    .default([]),
});
export type GraphLead = {
  id: string;
  createdTime: string | null;
  adId: string | null;
  campaign: string | null;
  formId: string | null;
  fields: { name: string; value: string }[];
};

export async function retrieveLead(
  c: GraphConfig,
  pageToken: string,
  leadgenId: string,
): Promise<GraphLead> {
  const url = withToken(c, pageToken, encodeURIComponent(leadgenId), {
    fields: 'created_time,ad_id,campaign_name,form_id,field_data,is_organic',
  });
  const out = await call(leadResponse, url, { method: 'GET', headers: bearer(pageToken) });
  return {
    id: out.id,
    createdTime: out.created_time ?? null,
    adId: out.ad_id ?? null,
    campaign: out.campaign_name ?? null,
    formId: out.form_id ?? null,
    fields: out.field_data.map((f) => ({ name: f.name, value: f.values.join(', ') })),
  };
}
