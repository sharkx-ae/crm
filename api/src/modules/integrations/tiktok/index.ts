import { type LeadAdapter, oauthSteps } from '../_shared/adapter.ts';
import { tiktokDisconnect } from './disconnect.ts';
import { tiktokHealth, tiktokRefresh } from './health.ts';
import { tiktokPoll, tiktokProcessEvent } from './process.ts';
import { tiktokCallback, tiktokChoices, tiktokSaveChoices, tiktokStart } from './service.ts';

// F9a · TikTok lead forms behind the shared adapter shape. `fixture`: verified on docs-shape fixtures only (no TikTok
// credentials yet). While the app credentials are unset the hub card reads "Awaiting access" (`awaitingUntilConfigured`).
// Flipping to `live` is this one value, after the go-live checklist in docs/specs/F9a-technical-plan.md §8.
// Leads arrive by webhook (primary, real time) and by `poll` (safety net), both through `ingestLead`.
export const tiktokAdapter: LeadAdapter = {
  platform: 'tiktok',
  release: 'fixture',
  awaitingUntilConfigured: true,
  steps: oauthSteps(),
  connectEnabled: (on) => on.tiktok,
  reasonKey: 'awaiting',
  oauth: { start: tiktokStart, callback: tiktokCallback },
  choices: tiktokChoices,
  saveChoices: tiktokSaveChoices,
  disconnect: tiktokDisconnect,
  webhookProvider: 'tiktok',
  processEvent: tiktokProcessEvent,
  poll: tiktokPoll,
  health: tiktokHealth,
  refresh: tiktokRefresh,
};
