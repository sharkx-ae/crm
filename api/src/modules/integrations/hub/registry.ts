import type { ConnectStep, HubPlatform } from '../../../contracts/hub.ts';
import { csvDescriptor } from '../csv/index.ts';
import { websiteDescriptor } from '../website/index.ts';

// Fixed order is the tie-break after health (broken first). The badge is this table, never integrations.mode.
// Meta, Google, TikTok, LinkedIn and Snapchat are not checked against a live account in this pass.

export type Adapter = {
  platform: HubPlatform;
  release: 'live' | 'fixture' | 'awaiting';
  steps: ConnectStep[];
  /** False means Connect stays disabled and startConnect writes nothing. */
  connectEnabled: (metaConfigured: boolean) => boolean;
  reasonKey: string | null;
};

const awaiting = (platform: HubPlatform, labelKey: string): Adapter => ({
  platform,
  release: 'awaiting',
  steps: [{ kind: 'oauth', labelKey }],
  connectEnabled: () => false,
  reasonKey: 'awaiting',
});

export const adapters: readonly Adapter[] = [
  {
    platform: 'whatsapp',
    release: 'fixture',
    steps: [{ kind: 'qr', labelKey: 'wizard.step.qr' }],
    connectEnabled: (meta) => meta,
    reasonKey: 'awaiting',
  },
  awaiting('meta', 'wizard.step.oauth'),
  awaiting('google', 'wizard.step.oauth'),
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
