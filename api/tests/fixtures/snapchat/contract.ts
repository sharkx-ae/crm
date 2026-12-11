import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setSnapchatFetch, TOKEN_URL } from '../../../src/modules/integrations/snapchat/api.ts';
import type { Call, PolledPack, Seen } from '../../helpers/polled-pack.ts';

/** The signing secret a fixture webhook create returns. Sealed, never stored in clear. */
export const SNAPCHAT_WEBHOOK_SECRET = 'SC-HMAC-FIXTURE-DO-NOT-LEAK-0123456789abcdef';

// F9b: the Snapchat pack for the shared contract test and the polled-platform suites. Docs-shape fixtures
// (`"_shape": "docs, not recorded"`).
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const ACCOUNT_1 = 'ad000000-0000-4000-8000-000000000001';
const ACCOUNT_2 = 'ad000000-0000-4000-8000-000000000002';
const FORM_1 = 'f1000000-0000-4000-8000-000000000001';
const FORM_2 = 'f1000000-0000-4000-8000-000000000002';
let seen: Seen[] = [];
let override: Partial<Record<Call, (seen: Seen) => Response | Promise<Response>>> = {};

function callOf(url: URL, method: string, body: string | null): Call | null {
  if (`${url.origin}${url.pathname}` === TOKEN_URL) {
    return new URLSearchParams(body ?? '').get('grant_type') === 'refresh_token'
      ? 'refresh'
      : 'token';
  }
  if (url.pathname === '/v1/me/organizations') return 'accounts';
  if (/^\/v1\/adaccounts\/[^/]+\/lead_generation_forms$/.test(url.pathname)) return 'forms';
  if (/^\/v1\/lead_generation_forms\/[^/]+\/leads$/.test(url.pathname) && method === 'GET')
    return 'leads';
  if (
    url.pathname === '/v1/lead_gen/integrations/public_webhook' ||
    /^\/v1\/lead_gen\/forms\/[^/]+\/integrations$/.test(url.pathname) ||
    (method === 'DELETE' && /^\/v1\/lead_gen\/integrations\/[^/]+$/.test(url.pathname))
  ) {
    return 'webhook';
  }
  return null;
}

/**
 * One lead and a next link every time: the form has more leads than the pages one run may read. The lead belongs to a form
 * nobody connected, so reading it is all it costs (nothing is ingested).
 */
const endlessLeads = (s: Seen): Response => {
  const formId = s.url.pathname.split('/')[3];
  const first = fixture<{ leads: { lead: Record<string, unknown> }[] }>('leads').leads[0];
  return json(200, {
    leads: [{ lead: { ...first?.lead, id: 'SC-ENDLESS', form_id: 'a-form-nobody-connected' } }],
    paging: {
      next_link: `https://adsapi.snapchat.com/v1/lead_generation_forms/${formId}/leads?more=1`,
    },
  });
};

/** Only the leads of the form in the path. */
const defaultLeads = (s: Seen): Response => {
  const formId = s.url.pathname.split('/')[3];
  const all = fixture<{ leads: { lead: { form_id: string } }[] }>('leads');
  return json(200, { ...all, leads: all.leads.filter((l) => l.lead.form_id === formId) });
};

const stub: PolledPack['stub'] = (over = {}) => {
  seen = [];
  override = over;
  setSnapchatFetch(async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : null;
    const call = callOf(url, method, body);
    if (!call) return json(404, {});
    const s: Seen = { call, method, url, body, headers: new Headers(init.headers) };
    seen.push(s);
    const hit = override[call];
    if (hit) return hit(s);
    if (call === 'token') return json(200, fixture('oauth-token'));
    if (call === 'refresh') return json(200, fixture('refresh-token'));
    if (call === 'accounts') return json(200, fixture('organizations'));
    if (call === 'forms') return json(200, fixture('lead-forms'));
    if (call === 'webhook') return webhookAnswer(s);
    return defaultLeads(s);
  });
};

/** An empty list, or the documented create response. Docs-shape: camelCase, `"_shape": "docs, not recorded"`. */
function webhookAnswer(s: Seen): Response {
  if (s.method === 'DELETE') return json(200, { request_status: 'SUCCESS' });
  if (s.method === 'POST') {
    const formId = JSON.parse(s.body ?? '{}').webhook_integrations?.[0]?.form_id ?? FORM_1;
    return json(200, {
      requestStatus: '200',
      webhookIntegrations: [
        {
          subRequestStatus: '200',
          webhookIntegration: {
            formId,
            integrationId: 'wh000000-0000-4000-8000-000000000001',
            webhookUrl: 'http://localhost:4000/webhooks/snapchat',
            hmacSecret: SNAPCHAT_WEBHOOK_SECRET,
          },
        },
      ],
    });
  }
  return json(200, { requestStatus: '200', partnerIntegrations: [] });
}

export const snapchatPack: PolledPack = {
  platform: 'snapchat',
  prefix: 'snapchat:',
  formIds: [`snapchat:${FORM_1}`, `snapchat:${FORM_2}`],
  accountIds: [ACCOUNT_1, ACCOUNT_2],
  forms: [FORM_1, FORM_2],
  leads: { form1: ['SC-LEAD-0001', 'SC-LEAD-0002'], form2: 'SC-LEAD-0003', other: null },
  secrets: [
    'SCFIXTUREaccess0123456789',
    'SCFIXTURErefresh0123456789',
    'SCFIXTURErenewed0123456789',
    SNAPCHAT_WEBHOOK_SECRET,
  ],
  stub,
  seen: () => seen,
  stubNetwork: () => stub(),
  resetNetwork() {
    override = {};
    seen = [];
    setSnapchatFetch(undefined);
  },
  fail: {
    auth: () => json(401, fixture('error-token')),
    permission: () => json(403, fixture('error-forbidden')),
    rateLimit: () => json(429, fixture('error-rate-limit')),
    down: () => json(503, {}),
  },
  defaultLeads,
  endlessLeads,
  stubForms: () => json(200, fixture('lead-forms')),
  noAccounts: () => json(200, fixture('organizations-empty')),
  sharesOnly: (accountId) => () =>
    json(200, {
      organizations: [
        {
          organization: {
            id: 'org',
            name: 'Falcon',
            ad_accounts: [{ id: accountId, name: 'Only one' }],
          },
        },
      ],
    }),
  windowOf(s) {
    const q = s.url.searchParams;
    return { from: new Date(q.get('start_time') ?? ''), to: new Date(q.get('end_time') ?? '') };
  },
  async choose({ adapter, session, projectId, cfg }) {
    // First save: the ad account. Second: the lead form of that account.
    await adapter.saveChoices?.(session, projectId, [ACCOUNT_1], cfg);
    await adapter.saveChoices?.(session, projectId, [FORM_1], cfg);
  },
  async deliver(ctx) {
    // Snap delivers the lead on the webhook. The body is the documented shape with fake personal data.
    const out = await ctx.adapter.processEvent?.(
      {
        id: randomUUID(),
        projectId: null,
        payload: {
          form_id: FORM_1,
          lead_id: 'SC-LEAD-0001',
          create_time: '1715990163718',
          campaign_name: 'Villas December',
          ad_id: 'ab000000-0000-4000-8000-000000000001',
          first_name: 'Omar',
          last_name: 'Haddad',
          email: 'omar@example.test',
          phone_number: '+971502223344',
        },
      },
      ctx.cfg,
      { warn: () => undefined },
    );
    return { note: out?.note ?? null };
  },
  expected: {
    externalId: 'SC-LEAD-0001',
    formId: `snapchat:${FORM_1}`,
    name: 'Omar Haddad',
    phone: '+971502223344',
    email: 'omar@example.test',
  },
  async revoke() {
    // There is no list-leads call. A refused token is noticed on the hourly account probe (live mode).
    stub({ accounts: () => json(401, fixture('error-token')) });
  },
};
