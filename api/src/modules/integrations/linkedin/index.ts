import { type AccountFormsDriver, makeAccountFormsSlots } from '../_shared/account-forms.ts';
import { type LeadAdapter, oauthSteps } from '../_shared/adapter.ts';
import {
  authUrl,
  exchangeCode,
  listAccountIds,
  listAccounts,
  listForms,
  listLeads,
} from './api.ts';

// F9b · LinkedIn Lead Gen Forms behind the shared adapter shape. `fixture`: verified on docs-shape fixtures only (no
// LinkedIn credentials yet). While the app credentials are unset the card reads "Awaiting access". Leads arrive by polling
// only (plan D1). Flipping to `live` is this one value, after the go-live checklist in docs/specs/F9b-technical-plan.md §10.

export const NOTE_ACCESS = 'linkedin_access';

export const linkedinDriver: AccountFormsDriver = {
  platform: 'linkedin',
  formPrefix: 'linkedin:',
  noteAccess: NOTE_ACCESS,
  leadsBy: 'account',
  reasons: {
    noAccount: 'linkedin_account_missing',
    permission: 'linkedin_permission_missing',
    unavailable: 'linkedin_unavailable',
  },
  enabled: (cfg) => cfg.linkedin ?? null,
  authUrl,
  async exchange(app, redirectUri, code, now) {
    const grant = await exchangeCode(app, redirectUri, code, now);
    const ids = await listAccountIds(grant.accessToken);
    return {
      secret: {
        token: grant.accessToken,
        refresh: grant.refreshToken,
        accessExpiresAt: null,
        accountId: null,
        name: null,
        ids,
      },
      expiresAt: grant.expiresAt,
    };
  },
  accounts: (_app, secret) => listAccounts(secret.token, secret.ids),
  forms: async (secret, accountId) =>
    (await listForms(secret.token, accountId)).map((f) => ({ id: f.id, name: f.name })),
  async fields(secret, accountId, formId) {
    const form = (await listForms(secret.token, accountId)).find((f) => f.id === formId);
    return [...(form?.questions.values() ?? [])];
  },
  async leads(secret, { accountId, window }) {
    const forms = await listForms(secret.token, accountId);
    return listLeads(secret.token, accountId, window, forms);
  },
};

export const linkedinAdapter: LeadAdapter = {
  platform: 'linkedin',
  release: 'fixture',
  awaitingUntilConfigured: true,
  steps: oauthSteps(),
  connectEnabled: (on) => on.linkedin,
  reasonKey: 'awaiting',
  ...makeAccountFormsSlots(linkedinDriver),
};
