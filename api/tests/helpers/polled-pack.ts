import type { ContractCtx, ContractPack } from './adapter-contract.ts';

// F9b: what the two polled platforms (LinkedIn, Snapchat) supply to the shared suites: the contract test, and the connect,
// poll and health suites in src/modules/integrations/_shared/account-*.test.ts. One pack per platform in
// tests/fixtures/<platform>/contract.ts. The network is stubbed with docs-shape fixtures: no real call is ever made.

/** The logical calls a polled platform's client makes. */
export type Call = 'token' | 'refresh' | 'accounts' | 'forms' | 'leads' | 'webhook';

export type Seen = { call: Call; method: string; url: URL; body: string | null; headers: Headers };

export type PolledPack = ContractPack & {
  platform: 'linkedin' | 'snapchat';
  /** The two ad accounts the sign-in shares (the first is the one the contract chooses). */
  accountIds: [string, string];
  /** The two forms of the first ad account, as the person sees them (no prefix). The contract connects the first. */
  forms: [string, string];
  /** The prefix `lead_forms.external_form_id` carries. */
  prefix: string;
  /** External ids of the sample leads: of form 1 (the first is `expected`, the second is a test lead), of form 2, of a form nobody connected. */
  leads: { form1: [string, string]; form2: string; other: string | null };
  /** Strings that must never reach a log, an audit row or an error, nor sit in the database in clear. */
  secrets: string[];
  /** Replaces the network with the fixtures; `over` answers a logical call differently (a failure, say). */
  stub(over?: Partial<Record<Call, (seen: Seen) => Response | Promise<Response>>>): void;
  /** The calls made since the last `stub`. */
  seen(): Seen[];
  fail: { auth(): Response; permission(): Response; rateLimit(): Response; down(): Response };
  /** The sign-in answer for a person who shares no ad account (not an Organization Admin / no ad account role). */
  noAccounts(): Response;
  /** The `accounts` answer for a person who shares only this ad account (the one chosen earlier is no longer shared). */
  sharesOnly(accountId: string): (seen: Seen) => Response;
  /** The fixture answer to the `forms` call (a test that fails only a later call needs it). */
  stubForms(): Response;
  /** What `stub()` answers a leads call with (a test that fails only some leads calls falls back to it). */
  defaultLeads(s: Seen): Response;
  /** A leads answer that always says there is more (every page full, or a next link): the platform has more than a run reads. */
  endlessLeads(s: Seen): Response;
  /** The time range a leads call asked for. */
  windowOf(s: Seen): { from: Date; to: Date };
};

export type PackCtx = ContractCtx & { integrationId: string };
