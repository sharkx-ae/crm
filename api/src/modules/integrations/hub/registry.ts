import type { ConnectStep, HubPlatform } from '../../../contracts/hub.ts';
import { whatsappHealth, whatsappRefresh } from '../../whatsapp/index.ts';
import { csvDescriptor } from '../csv/index.ts';
import { websiteDescriptor } from '../website/index.ts';

// Fixed order is the tie-break after health (broken first). The badge is this table, never integrations.mode.
// Meta, Google, TikTok, LinkedIn and Snapchat are not checked against a live account in this pass.
// `health` is a cheap database read (safe often). `refresh` calls the platform (WhatsApp: about once an hour).

/** Which platforms have their credentials on this environment. */
export type Configured = { meta: boolean; google: boolean };

export type Adapter = {
  platform: HubPlatform;
  release: 'live' | 'fixture' | 'awaiting';
  steps: ConnectStep[];
  /** False means Connect stays disabled and startConnect writes nothing. */
  connectEnabled: (on: Configured) => boolean;
  reasonKey: string | null;
  /** Present when this platform can report health. WhatsApp takes `{ projectId, integrationId }`. */
  health?: typeof whatsappHealth;
  /** Graph probe, about once an hour. WhatsApp takes `{ projectId, integrationId }`. */
  refresh?: typeof whatsappRefresh;
};

const awaiting = (platform: HubPlatform, labelKey: string): Adapter => ({
  platform,
  release: 'awaiting',
  steps: [{ kind: 'oauth', labelKey }],
  connectEnabled: () => false,
  reasonKey: 'awaiting',
});

const oauthAdapter = (platform: HubPlatform, enabled: (on: Configured) => boolean): Adapter => ({
  platform,
  release: 'fixture',
  steps: [
    { kind: 'oauth', labelKey: 'wizard.step.oauth' },
    { kind: 'select', labelKey: 'wizard.step.select' },
    { kind: 'mapping', labelKey: 'wizard.step.mapping' },
  ],
  connectEnabled: enabled,
  reasonKey: 'awaiting',
});

export const adapters: readonly Adapter[] = [
  {
    platform: 'whatsapp',
    release: 'fixture',
    steps: [{ kind: 'qr', labelKey: 'wizard.step.qr' }],
    connectEnabled: (on) => on.meta,
    reasonKey: 'awaiting',
    health: whatsappHealth,
    refresh: whatsappRefresh,
  },
  // F5/F6: sign in, choose, check the fields. `fixture` until Meta App Review and the first real Google lead (plan §0);
  // flipping to `live` is this one value.
  oauthAdapter('meta', (on) => on.meta),
  oauthAdapter('google', (on) => on.google),
  awaiting('tiktok', 'wizard.step.oauth'),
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

const HEALTH_RANK = { broken: 0, needs_attention: 1, not_connected: 2, connected: 3 } as const;

export function healthRank(status: keyof typeof HEALTH_RANK): number {
  return HEALTH_RANK[status];
}

export function platformRank(platform: HubPlatform): number {
  return adapters.findIndex((a) => a.platform === platform);
}
