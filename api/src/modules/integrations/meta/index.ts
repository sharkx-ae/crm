import { type LeadAdapter, oauthSteps } from '../_shared/adapter.ts';
import {
  metaCallback,
  metaChoices,
  metaDisconnect,
  metaHealth,
  metaProcessEvent,
  metaSaveChoices,
  metaStart,
} from './service.ts';

// F5 · Meta Lead Ads behind the shared adapter shape (F9a). `fixture` until Meta App Review: flipping to `live` is this one value.
export const metaAdapter: LeadAdapter = {
  platform: 'meta',
  release: 'fixture',
  steps: oauthSteps(),
  connectEnabled: (on) => on.meta,
  reasonKey: 'awaiting',
  oauth: { start: metaStart, callback: metaCallback },
  choices: metaChoices,
  saveChoices: metaSaveChoices,
  disconnect: metaDisconnect,
  webhookProvider: 'meta',
  processEvent: metaProcessEvent,
  health: ({ projectId, integrationId }, _cfg, now) => metaHealth(projectId, integrationId, now),
};
