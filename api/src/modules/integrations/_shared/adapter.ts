import type { HealthState } from '../../../contracts/common.ts';
import type { Choice } from '../../../contracts/functions.ts';
import type { ConnectStep, HubPlatform } from '../../../contracts/hub.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import type { CallbackResult, ConnectConfig } from '../connect/config.ts';

// F9a · the one shape every lead source implements (CONTRACTS §4 "Adapter"). The hub, the OAuth callback route, the
// webhook dispatcher and the poll job call an adapter through `hub/registry.ts`; none of them branches on a platform
// name. A platform fills only the slots it has: Meta and TikTok have OAuth, a webhook and health; Google has no
// pick-list; LinkedIn (F9b) has no webhook, only `poll`.

/** Platforms that sign in through OAuth and come back to `/api/oauth/<platform>/callback`. */
export type OauthPlatform = 'meta' | 'google' | 'tiktok' | 'linkedin' | 'snapchat';

/** Which platforms have their credentials on this environment (the hub's Connect button follows it). */
export type Configured = {
  meta: boolean;
  google: boolean;
  tiktok: boolean;
  linkedin: boolean;
  snapchat: boolean;
};

export type AdapterLog = { warn(obj: Record<string, unknown>, msg: string): void };

export type OauthQuery = {
  code?: string | undefined;
  state?: string | undefined;
  error?: string | undefined;
};

export type AdapterHealth = { status: HealthState; note?: string | null };

/** A stored `webhook_events` row, as far as an adapter needs it. `projectId` is null until the adapter routes it. */
export type WebhookEvent = { id: string; payload: unknown; projectId: string | null };

type HealthRef = { projectId: string; integrationId: string };

export type LeadAdapter = {
  platform: HubPlatform;
  release: 'live' | 'fixture' | 'awaiting';
  /**
   * While `connectEnabled` is false the hub card says `awaiting` instead of `release` (a platform with no credentials yet
   * reads "Awaiting platform access"; once they are set it shows its own release, e.g. Test mode). Meta and Google keep
   * showing `fixture` with their reason, so only TikTok (F9a) sets this.
   */
  awaitingUntilConfigured?: boolean;
  steps: ConnectStep[];
  /** False means Connect stays disabled and startConnect writes nothing. */
  connectEnabled: (on: Configured) => boolean;
  reasonKey: string | null;

  /** OAuth adapters only. `callback` never throws: a failure is a `reason` and nothing stored. */
  oauth?: {
    start(
      session: ResolvedSession,
      projectId: string,
      cfg: ConnectConfig,
    ): Promise<{ integrationId: string; oauthUrl: string }>;
    callback(
      cfg: ConnectConfig,
      session: ResolvedSession,
      q: OauthQuery,
      log: AdapterLog,
    ): Promise<CallbackResult>;
  };
  choices?(
    projectId: string,
    cfg: ConnectConfig,
  ): Promise<{ choices: Choice[]; stage?: 'account' | 'forms' }>;
  saveChoices?(
    session: ResolvedSession,
    projectId: string,
    ids: string[],
    cfg: ConnectConfig,
  ): Promise<void>;
  /**
   * L6 / R4: take the connection apart (stored tokens and chosen forms out, row back to "not connected"; leads stay).
   * One transaction, one audit row, idempotent. Meta, Snapchat, Google, TikTok and LinkedIn fill it. WhatsApp is the
   * hub branch, because it disconnects one number at a time.
   */
  disconnect?(
    session: ResolvedSession,
    projectId: string,
    cfg: ConnectConfig,
    log: AdapterLog,
  ): Promise<{ pages: number; forms: number }>;

  /** `webhook_events.provider` this adapter consumes. */
  webhookProvider?: string;
  /**
   * One stored delivery. Returns the note for the row's `error` column (null = clean), or `null` when the delivery is
   * not this adapter's (the row is then left unprocessed for its owner). Transient trouble throws so the queue retries.
   */
  processEvent?(
    event: WebhookEvent,
    cfg: ConnectConfig,
    log: AdapterLog,
  ): Promise<{ note: string | null } | null>;
  /** One poll of one connected integration (job `lead.poll`). Idempotent: a lead seen twice is one lead. */
  poll?(
    projectId: string,
    integrationId: string,
    cfg: ConnectConfig,
    log: AdapterLog,
    now?: Date,
  ): Promise<{ ingested: number; note: string | null }>;

  /** A cheap read of our own tables (safe every 5 minutes). */
  health?(ref: HealthRef, cfg: ConnectConfig, now?: Date): Promise<AdapterHealth>;
  /** A probe of the platform, about once an hour; skips when `mode` is not `live` or there is no token. */
  refresh?(ref: HealthRef, cfg: ConnectConfig): Promise<AdapterHealth>;
};

/** The three steps of an OAuth lead source: sign in, choose, check the fields. */
export const oauthSteps = (): ConnectStep[] => [
  { kind: 'oauth', labelKey: 'wizard.step.oauth' },
  { kind: 'select', labelKey: 'wizard.step.select' },
  { kind: 'mapping', labelKey: 'wizard.step.mapping' },
];
