import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WebhookEvent } from '../../../src/modules/integrations/_shared/adapter.ts';
import { setGoogleFetch } from '../../../src/modules/integrations/google/oauth.ts';
import type { ContractPack } from '../../helpers/adapter-contract.ts';

// F9a: the Google pack for the shared adapter contract test. Same fixtures as tests/http/lead-sources.test.ts.
const fixture = <T = unknown>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `${name}.json`), 'utf8')) as T;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const log = { warn: () => undefined };

let revoked = false;

export const googlePack: ContractPack = {
  platform: 'google',
  formIds: ['google:9100000001'],
  stubNetwork() {
    setGoogleFetch(async (url) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return revoked ? json(400, fixture('token-revoked')) : json(200, fixture('token'));
      }
      if (url.startsWith('https://openidconnect.googleapis.com/')) {
        return json(200, fixture('userinfo'));
      }
      return json(404, {});
    });
  },
  resetNetwork() {
    revoked = false;
    setGoogleFetch(undefined);
  },
  async choose({ adapter, session, projectId, cfg }) {
    // Google has no pick-list: the person types the Ads customer id.
    await adapter.saveChoices?.(session, projectId, ['1234567890'], cfg);
  },
  sample({ projectId }) {
    const { google_key: _key, ...payload } = fixture<Record<string, unknown>>('lead-search');
    return { id: randomUUID(), payload, projectId };
  },
  async deliver(ctx) {
    const out = await ctx.adapter.processEvent?.(this.sample?.(ctx) as WebhookEvent, ctx.cfg, log);
    return { note: out?.note ?? null };
  },
  expected: {
    externalId: 'GOOGLE-LEAD-SEARCH-0001',
    formId: 'google:9100000001',
    name: 'Omar Haddad',
    phone: '+971509876543',
    email: 'omar@example.test',
  },
  async revoke() {
    revoked = true; // Google notices on the next health probe: the refresh grant is refused (invalid_grant).
  },
};
