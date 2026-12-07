import type { ResolvedSession } from '../../src/lib/http/route.ts';
import type { LeadAdapter, WebhookEvent } from '../../src/modules/integrations/_shared/adapter.ts';
import type { ConnectConfig } from '../../src/modules/integrations/connect/config.ts';

// F9a: what one platform supplies to the shared adapter contract test (src/modules/integrations/_shared/adapter-contract.test.ts).
// One pack per platform in tests/fixtures/<platform>/contract.ts: recorded-shape fixtures and a stubbed network, no real calls.

export type ContractCtx = {
  adapter: LeadAdapter;
  session: ResolvedSession;
  projectId: string;
  cfg: ConnectConfig;
};

export type ContractPack = {
  platform: 'meta' | 'google' | 'tiktok' | 'linkedin' | 'snapchat';
  /** Form ids the pack connects. `lead_forms.external_form_id` is unique across clients, so the test frees them first. */
  formIds: string[];
  /** Stubs the platform's network with fixtures. Called before every test; `resetNetwork` after. */
  stubNetwork(): void;
  resetNetwork(): void;
  /** After a good callback: the choices the person makes (account, forms), through the adapter only. */
  choose(ctx: ContractCtx): Promise<void>;
  /** Webhook adapters: one delivery of one lead, as the dispatcher would hand it to `processEvent`. */
  sample?(ctx: ContractCtx): WebhookEvent;
  /**
   * One delivery of the sample lead through the adapter, by whichever way it gets leads: `processEvent` for a webhook, `poll`
   * for a polled platform. Returns the note the adapter reports.
   */
  deliver(ctx: ContractCtx & { integrationId: string }): Promise<{ note: string | null }>;
  expected: {
    externalId: string;
    formId: string;
    name: string;
    phone: string;
    email: string;
  };
  /** Makes the platform refuse the stored token, and lets the adapter notice it (a platform probe or the next lead). */
  revoke(ctx: ContractCtx & { integrationId: string }): Promise<void>;
};
