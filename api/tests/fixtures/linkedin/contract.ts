import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PATHS,
  setLinkedinFetch,
  TOKEN_URL,
} from '../../../src/modules/integrations/linkedin/api.ts';
import type { Call, PolledPack, Seen } from '../../helpers/polled-pack.ts';

// F9b: the LinkedIn pack for the shared contract test and the polled-platform suites. Docs-shape fixtures
// (`"_shape": "docs, not recorded"`).
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const ACCOUNT_1 = '508123456';
const ACCOUNT_2 = '508123457';
let seen: Seen[] = [];
let override: Partial<Record<Call, (seen: Seen) => Response | Promise<Response>>> = {};

function callOf(url: URL, method: string): Call | null {
  if (`${url.origin}${url.pathname}` === TOKEN_URL) return 'token';
  const path = url.pathname.replace('/rest/', '');
  if (path === PATHS.accountUsers) return 'accounts';
  if (path.startsWith(`${PATHS.account}/`)) return 'accounts';
  if (path === PATHS.forms && method === 'GET') return 'forms';
  if (path === PATHS.responses) return 'leads';
  return null;
}

const defaultLeads = (s: Seen): Response => {
  // The fixture dates are a fixed sample. A poll asks for "now", and a lead outside that window means the time
  // filter did not apply, so the window would never be called read. Place the sample inside the asked window.
  const body = structuredClone(
    fixture<{ elements: { submittedAt?: number }[] }>('lead-form-responses'),
  );
  const range = s.url.searchParams.get('submittedAtTimeRange') ?? '';
  const from = Number(/start:(\d+)/.exec(range)?.[1]);
  const to = Number(/end:(\d+)/.exec(range)?.[1]);
  if (Number.isFinite(from) && Number.isFinite(to) && to > from && body.elements.length > 0) {
    const step = (to - from) / (body.elements.length + 1);
    for (const [i, el] of body.elements.entries())
      el.submittedAt = Math.round(from + step * (i + 1));
  }
  return json(200, body);
};

/**
 * A full page (100) every time: the account has more leads than the pages one run may read. They are leads of a form nobody
 * connected, so reading them is all it costs (nothing is ingested).
 */
const endlessLeads = (_s: Seen): Response => {
  const first = fixture<{ elements: Record<string, unknown>[] }>('lead-form-responses').elements[0];
  return json(200, {
    elements: Array.from({ length: 100 }, (_, i) => ({
      ...first,
      id: `LI-ENDLESS-${i}`,
      versionedLeadGenFormUrn: 'urn:li:versionedLeadGenForm:(urn:li:leadGenForm:9999,1)',
    })),
  });
};

const stub: PolledPack['stub'] = (over = {}) => {
  seen = [];
  override = over;
  setLinkedinFetch(async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    const call = callOf(url, method);
    if (!call) return json(404, {});
    const s: Seen = {
      call,
      method,
      url,
      body: typeof init.body === 'string' ? init.body : null,
      headers: new Headers(init.headers),
    };
    seen.push(s);
    const hit = override[call];
    if (hit) return hit(s);
    if (call === 'token') return json(200, fixture('oauth-token'));
    if (url.pathname.endsWith(PATHS.accountUsers)) return json(200, fixture('ad-account-users'));
    if (call === 'accounts') {
      return json(200, fixture(`ad-account-${url.pathname.split('/').pop()}`));
    }
    if (call === 'forms') return json(200, fixture('lead-forms'));
    return defaultLeads(s);
  });
};

export const linkedinPack: PolledPack = {
  platform: 'linkedin',
  prefix: 'linkedin:',
  formIds: ['linkedin:9001', 'linkedin:9002'],
  accountIds: [ACCOUNT_1, ACCOUNT_2],
  forms: ['9001', '9002'],
  leads: { form1: ['LI-LEAD-0001', 'LI-LEAD-0002'], form2: 'LI-LEAD-0003', other: 'LI-LEAD-OTHER' },
  secrets: ['LIFIXTUREaccess0123456789', 'LIFIXTURErefresh0123456789'],
  stub,
  seen: () => seen,
  stubNetwork: () => stub(),
  resetNetwork() {
    override = {};
    seen = [];
    setLinkedinFetch(undefined);
  },
  fail: {
    auth: () => json(401, fixture('error-token')),
    permission: () => json(403, fixture('error-permission')),
    rateLimit: () => json(429, fixture('error-rate-limit')),
    down: () => json(503, {}),
  },
  defaultLeads,
  endlessLeads,
  stubForms: () => json(200, fixture('lead-forms')),
  noAccounts: () => json(200, { elements: [] }),
  sharesOnly: (accountId) => (s) =>
    s.url.pathname.endsWith(PATHS.accountUsers)
      ? json(200, { elements: [{ account: `urn:li:sponsoredAccount:${accountId}` }] })
      : json(200, fixture(`ad-account-${accountId}`)),
  windowOf(s) {
    const q = s.url.searchParams;
    return {
      from: new Date(Number(/start:(\d+)/.exec(q.get('submittedAtTimeRange') ?? '')?.[1])),
      to: new Date(Number(/end:(\d+)/.exec(q.get('submittedAtTimeRange') ?? '')?.[1])),
    };
  },
  async choose({ adapter, session, projectId, cfg }) {
    // First save: the ad account. Second: the lead form of that account.
    await adapter.saveChoices?.(session, projectId, [ACCOUNT_1], cfg);
    await adapter.saveChoices?.(session, projectId, ['9001'], cfg);
  },
  async deliver(ctx) {
    const out = await ctx.adapter.poll?.(ctx.projectId, ctx.integrationId, ctx.cfg, {
      warn: () => undefined,
    });
    return { note: out?.note ?? null };
  },
  expected: {
    externalId: 'LI-LEAD-0001',
    formId: 'linkedin:9001',
    name: 'Layla Mansour',
    phone: '+971501112233',
    email: 'layla@example.test',
  },
  async revoke(ctx) {
    stub({ leads: () => json(401, fixture('error-token')) });
    // LinkedIn notices on the next poll: the token is refused, the connection is marked broken.
    await this.deliver(ctx);
  },
};
