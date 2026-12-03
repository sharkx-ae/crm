import type { HubPlatform } from '../../../contracts/hub.ts';
import { whatsappHealth, whatsappRefresh } from '../../whatsapp/index.ts';
import type { LeadAdapter, OauthPlatform } from '../_shared/adapter.ts';
import { csvDescriptor } from '../csv/index.ts';
import { googleAdapter } from '../google/index.ts';
import { metaAdapter } from '../meta/index.ts';
import { tiktokAdapter } from '../tiktok/index.ts';
import { websiteDescriptor } from '../website/index.ts';

// Fixed order is the tie-break after health (broken first). The badge is this table, never integrations.mode.
// Meta, Google, TikTok, LinkedIn and Snapchat are not checked against a live account in this pass.
// The `LeadAdapter` shape lives in _shared/adapter.ts (F9a); this file is the list: order, release flags, simple entries.
// `health` is a cheap database read (safe often). `refresh` calls the platform (WhatsApp: about once an hour).

const awaiting = (platform: HubPlatform, labelKey: string): LeadAdapter => ({
  platform,
  release: 'awaiting',
  steps: [{ kind: 'oauth', labelKey }],
  connectEnabled: () => false,
  reasonKey: 'awaiting',
});

export const adapters: readonly LeadAdapter[] = [
  {
    platform: 'whatsapp',
    release: 'fixture',
    steps: [{ kind: 'qr', labelKey: 'wizard.step.qr' }],
    connectEnabled: (on) => on.meta,
    reasonKey: 'awaiting',
    // WhatsApp keeps its own pair; these only fit them to the one adapter signature.
    health: (ref, _cfg, now) => whatsappHealth(ref, now),
    refresh: (ref) => whatsappRefresh(ref),
  },
  // F5/F6: sign in, choose, check the fields. `fixture` until Meta App Review and the first real Google lead (plan §0);
  // flipping to `live` is the `release` value in each adapter's index.ts.
  metaAdapter,
  googleAdapter,
  tiktokAdapter,
  awaiting('linkedin', 'wizard.step.oauth'),
  awaiting('snapchat', 'wizard.step.oauth'),
  {
    platform: websiteDescriptor.platform,
    release: websiteDescriptor.release,
    steps: websiteDescriptor.steps,
    connectEnabled: () => true,
    reasonKey: null,
  },
  {
    platform: csvDescriptor.platform,
    release: csvDescriptor.release,
    steps: csvDescriptor.steps,
    connectEnabled: () => true,
    reasonKey: null,
  },
];

export const adapterByPlatform = new Map(adapters.map((a) => [a.platform, a]));

/** `webhook_events.provider` → the adapter that processes it (the webhook dispatcher). */
export const adapterByProvider = new Map<string, LeadAdapter>(
  adapters.flatMap((a) => (a.webhookProvider ? [[a.webhookProvider, a] as const] : [])),
);

/** The platforms whose OAuth callback the api accepts: every adapter with an `oauth` slot. */
export const oauthPlatforms = adapters.filter((a) => a.oauth).map((a) => a.platform) as [
  OauthPlatform,
  ...OauthPlatform[],
];

const HEALTH_RANK = { broken: 0, needs_attention: 1, not_connected: 2, connected: 3 } as const;

export function healthRank(status: keyof typeof HEALTH_RANK): number {
  return HEALTH_RANK[status];
}

export function platformRank(platform: HubPlatform): number {
  return adapters.findIndex((a) => a.platform === platform);
}
