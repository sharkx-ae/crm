import { type AccountFormsDriver, makeAccountFormsSlots } from '../_shared/account-forms.ts';
import { type LeadAdapter, oauthSteps } from '../_shared/adapter.ts';
import { LeadApiError } from '../_shared/api-error.ts';
import {
  authUrl,
  exchangeCode,
  listAccounts,
  listForms,
  listLeads,
  RENEW_BEFORE_MS,
  renewToken,
} from './api.ts';

// F9b · Snapchat lead ads behind the shared adapter shape. `fixture`: verified on docs-shape fixtures only (no Snapchat
// credentials yet). While the app credentials are unset the card reads "Awaiting access". Leads arrive by polling only
// (plan D1). Flipping to `live` is this one value, after the go-live checklist in docs/specs/F9b-technical-plan.md §10.

export const NOTE_ACCESS = 'snapchat_access';

export const snapchatDriver: AccountFormsDriver = {
  platform: 'snapchat',
  formPrefix: 'snapchat:',
  noteAccess: NOTE_ACCESS,
  leadsBy: 'form',
  // Not being an Organization Admin shows as "no ad account" or a refusal: one clear message either way.
  reasons: {
    noAccount: 'snapchat_org_admin_missing',
    permission: 'snapchat_org_admin_missing',
    unavailable: 'snapchat_unavailable',
  },
  enabled: (cfg) => cfg.snapchat ?? null,
  authUrl,
  async exchange(app, redirectUri, code, now) {
    const grant = await exchangeCode(app, redirectUri, code, now);
    const accounts = await listAccounts(grant.accessToken);
    return {
      secret: {
        token: grant.accessToken,
        refresh: grant.refreshToken,
        accessExpiresAt: grant.expiresAt,
        accountId: null,
        name: null,
        ids: accounts.map((a) => a.id),
      },
      // The access token lasts minutes and is renewed, so the token row has no expiry to warn about.
      expiresAt: null,
    };
  },
  async fresh(app, secret, now) {
    const over =
      secret.accessExpiresAt !== null && secret.accessExpiresAt - now.getTime() <= RENEW_BEFORE_MS;
    if (!over) return null;
    if (!secret.refresh) {
      throw new LeadApiError('auth');
    }
    const grant = await renewToken(app, secret.refresh, now);
    return {
      ...secret,
      token: grant.accessToken,
      refresh: grant.refreshToken ?? secret.refresh,
      accessExpiresAt: grant.expiresAt,
    };
  },
  accounts: (_app, secret) => listAccounts(secret.token),
  forms: async (secret, accountId) =>
    (await listForms(secret.token, accountId)).map((f) => ({ id: f.id, name: f.name })),
  async fields(secret, accountId, formId) {
    return (await listForms(secret.token, accountId)).find((f) => f.id === formId)?.fields ?? [];
  },
  async leads(secret, { formId, window }) {
    return formId ? listLeads(secret.token, formId, window) : { leads: [], truncated: false };
  },
};

export const snapchatAdapter: LeadAdapter = {
  platform: 'snapchat',
  release: 'fixture',
  awaitingUntilConfigured: true,
  steps: oauthSteps(),
  connectEnabled: (on) => on.snapchat,
  reasonKey: 'awaiting',
  ...makeAccountFormsSlots(snapchatDriver),
};
