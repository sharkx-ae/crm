import { type AccountFormsDriver, makeAccountFormsSlots } from '../_shared/account-forms.ts';
import { type LeadAdapter, oauthSteps } from '../_shared/adapter.ts';
import { LeadApiError } from '../_shared/api-error.ts';
import {
  authUrl,
  exchangeCode,
  LEAD_SCOPE,
  listAccountIds,
  listAccounts,
  listForms,
  listLeads,
} from './api.ts';
import { linkedinDisconnect } from './disconnect.ts';

// F9b · LinkedIn Lead Gen Forms behind the shared adapter shape. `fixture`: verified on docs-shape fixtures only (no
// LinkedIn credentials yet). While the app credentials are unset the card reads "Awaiting access". Leads arrive by polling
// only (plan D1). Flipping to `live` is this one value, after the go-live checklist in docs/specs/F9b-technical-plan.md §10.

export const NOTE_ACCESS = 'linkedin_access';
/** The card note when LinkedIn answers 426 NONEXISTENT_VERSION. The poll stops; the cursor stays. */
export const NOTE_VERSION = 'linkedin_version';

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
  heldNotes: [NOTE_VERSION],
  stopNote: (err) => (err.status === 426 ? NOTE_VERSION : null),
  enabled: (cfg) => cfg.linkedin ?? null,
  authUrl,
  async exchange(app, redirectUri, code, now) {
    const grant = await exchangeCode(app, redirectUri, code, now);
    // Read what LinkedIn granted. Without the lead scope no lead could ever arrive: stop, and store nothing (the caller turns
    // this into "linkedin_permission_missing"). A response that does not list scopes cannot be checked and is let through: the
    // docs say `scope` is returned, and a connection that still cannot read leads is reported by the poll.
    if (grant.scopes && !grant.scopes.includes(LEAD_SCOPE)) throw new LeadApiError('permission');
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
  disconnect: linkedinDisconnect,
};
