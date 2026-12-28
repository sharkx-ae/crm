import { type LeadAdapter, oauthSteps } from '../_shared/adapter.ts';
import { googleDisconnect } from './disconnect.ts';
import {
  googleCallback,
  googleHealth,
  googleProcessEvent,
  googleRefresh,
  googleSaveAccount,
  googleStart,
} from './service.ts';

// F6 · Google lead forms behind the shared adapter shape (F9a). `fixture` until the first real Google lead.
// No `choices`: without the Ads API there is no pick-list (plan D-G1), the person types the customer id.
export const googleAdapter: LeadAdapter = {
  platform: 'google',
  release: 'fixture',
  steps: oauthSteps(),
  connectEnabled: (on) => on.google,
  reasonKey: 'awaiting',
  oauth: { start: googleStart, callback: googleCallback },
  saveChoices: (session, projectId, ids) => googleSaveAccount(session, projectId, ids),
  disconnect: googleDisconnect,
  webhookProvider: 'google',
  processEvent: (event) => googleProcessEvent(event),
  health: ({ projectId, integrationId }, cfg, now) =>
    googleHealth(projectId, integrationId, cfg, now),
  refresh: ({ projectId, integrationId }, cfg) => googleRefresh(projectId, integrationId, cfg),
};

export { googleWebhookInfo, listConnectedForms } from './service.ts';
