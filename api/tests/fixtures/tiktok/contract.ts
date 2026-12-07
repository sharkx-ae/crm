import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WebhookEvent } from '../../../src/modules/integrations/_shared/adapter.ts';
import { PATHS, setTiktokFetch } from '../../../src/modules/integrations/tiktok/api.ts';
import type { ContractPack } from '../../helpers/adapter-contract.ts';

// F9a: the TikTok pack for the shared adapter contract test. Docs-shape fixtures (`"_shape": "docs, not recorded"`).
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const log = { warn: () => undefined };

let revoked = false;

export const tiktokPack: ContractPack = {
  platform: 'tiktok',
  formIds: ['tiktok:7200000000000000001'],
  stubNetwork() {
    setTiktokFetch(async (url) => {
      const path = new URL(url).pathname.replace('/open_api/v1.3/', '');
      if (path === PATHS.token) return json(200, fixture('oauth-token'));
      if (path === PATHS.advertisers) return json(200, fixture('advertisers'));
      if (path === PATHS.forms) return json(200, fixture('pages'));
      if (path === PATHS.fields) return json(200, fixture('page-fields'));
      if (path === PATHS.subscribe) return json(200, fixture('subscribe'));
      if (path === PATHS.leadGet) {
        return revoked ? json(200, fixture('error-token')) : json(200, fixture('lead'));
      }
      return json(404, {});
    });
  },
  resetNetwork() {
    revoked = false;
    setTiktokFetch(undefined);
  },
  async choose({ adapter, session, projectId, cfg }) {
    // First save: the advertiser. Second: the instant form of that advertiser.
    await adapter.saveChoices?.(session, projectId, ['7100000000000000001'], cfg);
    await adapter.saveChoices?.(session, projectId, ['7200000000000000001'], cfg);
  },
  sample() {
    return { id: randomUUID(), payload: fixture('webhook-lead'), projectId: null };
  },
  async deliver(ctx) {
    const out = await ctx.adapter.processEvent?.(this.sample?.(ctx) as WebhookEvent, ctx.cfg, log);
    return { note: out?.note ?? null };
  },
  expected: {
    externalId: '7300000000000000001',
    formId: 'tiktok:7200000000000000001',
    name: 'Layla Mansour',
    phone: '+971501112233',
    email: 'layla@example.test',
  },
  async revoke(ctx) {
    revoked = true;
    // TikTok notices on the next lead: the token is refused, the connection is marked broken.
    await ctx.adapter.processEvent?.(this.sample?.(ctx) as WebhookEvent, ctx.cfg, log);
  },
};
