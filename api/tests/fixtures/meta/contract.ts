import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WebhookEvent } from '../../../src/modules/integrations/_shared/adapter.ts';
import { setGraphFetch } from '../../../src/modules/integrations/meta/graph.ts';
import type { ContractPack } from '../../helpers/adapter-contract.ts';

// F9a: the Meta pack for the shared adapter contract test. Same fixtures as tests/http/lead-sources.test.ts.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const log = { warn: () => undefined };

let revoked = false;

export const metaPack: ContractPack = {
  platform: 'meta',
  formIds: ['200000000000001'],
  stubNetwork() {
    setGraphFetch(async (url) => {
      const path = new URL(url).pathname.replace(/\/v\d+\.0/, '');
      if (path === '/oauth/access_token') return json(200, fixture('oauth-token'));
      if (path === '/me/accounts') return json(200, fixture('pages'));
      if (path === '/debug_token') return json(200, fixture('debug-token'));
      if (path.endsWith('/leadgen_forms')) return json(200, fixture('forms'));
      if (path.endsWith('/subscribed_apps')) return json(200, fixture('subscribe'));
      if (path === '/200000000000001') return json(200, fixture('form-questions'));
      if (path === '/300000000000001') {
        return revoked ? json(400, fixture('error-token')) : json(200, fixture('lead'));
      }
      return json(404, { error: { code: 100 } });
    });
  },
  resetNetwork() {
    revoked = false;
    setGraphFetch(undefined);
  },
  async choose({ adapter, session, projectId, cfg }) {
    // First save: the Page. Second: the lead form of that Page.
    await adapter.saveChoices?.(session, projectId, ['100000000000001'], cfg);
    await adapter.saveChoices?.(session, projectId, ['200000000000001'], cfg);
  },
  sample() {
    return { id: randomUUID(), payload: fixture('leadgen-webhook'), projectId: null };
  },
  async deliver(ctx) {
    const out = await ctx.adapter.processEvent?.(this.sample?.(ctx) as WebhookEvent, ctx.cfg, log);
    return { note: out?.note ?? null };
  },
  expected: {
    externalId: '300000000000001',
    formId: '200000000000001',
    name: 'Sara Ahmed',
    phone: '+971501234567',
    email: 'sara@example.test',
  },
  async revoke(ctx) {
    revoked = true;
    // Meta notices on the next lead: the Page token is refused, the connection is marked broken.
    await ctx.adapter.processEvent?.(this.sample?.(ctx) as WebhookEvent, ctx.cfg, log);
  },
};
