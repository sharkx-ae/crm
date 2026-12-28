import type { Choice } from '../../contracts/functions.ts';
import type { HubCard, HubPlatform } from '../../contracts/hub.ts';
import type { MappingTarget } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { errorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from './cards.ts';

// Choosing the account, the forms and the fields on the phone (M16 S3), with the web's rules
// (web/src/components/integrations/lead-source-steps.tsx). Pure, so the tests run it without a screen.

/** The platforms that have a sign-in and keep connected forms. */
export const SETUP_PLATFORMS = ['meta', 'google', 'tiktok', 'linkedin', 'snapchat'] as const;
export type SetupPlatform = (typeof SETUP_PLATFORMS)[number];
/** The platforms whose choose step has two parts: the account (a Page, an ad account), then its forms. */
export type TwoPart = Exclude<SetupPlatform, 'google'>;

export const setupPlatformOf = (value: string): SetupPlatform | null =>
  (SETUP_PLATFORMS as readonly string[]).includes(value) ? (value as SetupPlatform) : null;
export const isSetupPlatform = (p: HubPlatform): p is SetupPlatform =>
  (SETUP_PLATFORMS as readonly string[]).includes(p);

export type SetupStep = 'signin' | 'account' | 'forms' | 'fields' | 'customer' | 'webhook';

// The web's stages (wizard.tsx), sign-in first. That one was done on the web, so the phone starts at 2, as a dialog
// resumed on the web does. Google's customer ID and its link and key are one stage there.
const STAGES: Readonly<Record<'google' | 'other', readonly SetupStep[]>> = {
  google: ['signin', 'account', 'fields'],
  other: ['signin', 'account', 'forms', 'fields'],
};

/** The stages of a platform, in order: "Step {n} of {total}" counts them. */
export const stepsOf = (platform: SetupPlatform): readonly SetupStep[] =>
  STAGES[platform === 'google' ? 'google' : 'other'];

export const stepNumber = (platform: SetupPlatform, step: SetupStep): number =>
  stepsOf(platform).indexOf(step === 'customer' || step === 'webhook' ? 'account' : step) + 1;

export const stepLabel = (platform: SetupPlatform, step: SetupStep): string =>
  t('integrations.setup.step', { n: stepNumber(platform, step), total: stepsOf(platform).length });

/** What the api calls the first list: a Page for Meta, an ad account for the others. */
export const accountKind = (platform: TwoPart): Choice['kind'] =>
  platform === 'meta' ? 'page' : 'account';

/**
 * Which part of the choose step the api's answer is for. The api says it (`stage`); without it the stage is guessed as the
 * web does: it is the forms part once any form is listed.
 */
export function stageOf(res: {
  choices: readonly Choice[];
  stage?: 'account' | 'forms' | undefined;
}): 'account' | 'forms' {
  if (res.stage) return res.stage;
  return res.choices.some((c) => c.kind === 'form') ? 'forms' : 'account';
}

export const formsIn = (choices: readonly Choice[]): Choice[] =>
  choices.filter((c) => c.kind === 'form');
export const accountsIn = (choices: readonly Choice[], platform: TwoPart): Choice[] =>
  choices.filter((c) => c.kind === accountKind(platform));

/** What was saved before comes back ticked: the forms the api marks as saved. */
export const savedForms = (choices: readonly Choice[]): string[] =>
  formsIn(choices)
    .filter((c) => c.saved === true)
    .map((c) => c.id);

/** The api takes at most this many ids in one save. */
export const MAX_PICKED = 50;

/** Adds or takes off one id. A form that is already saved stays: this step only adds forms. */
export function toggleForm(picked: readonly string[], choice: Choice): string[] {
  if (choice.saved) return [...picked];
  return picked.includes(choice.id)
    ? picked.filter((id) => id !== choice.id)
    : [...picked, choice.id];
}

/** "Select all": every form, or, when every form is ticked already, only the ones that were saved before. */
export function toggleAll(picked: readonly string[], forms: readonly Choice[]): string[] {
  const all = forms.map((f) => f.id);
  const every = all.length > 0 && all.every((id) => picked.includes(id));
  return every ? all.filter((id) => forms.find((f) => f.id === id)?.saved) : all;
}

/** Search is offered above ten forms. */
export const SEARCH_ABOVE = 10;
export const needsSearch = (forms: readonly Choice[]): boolean => forms.length > SEARCH_ABOVE;
export function searchForms(forms: readonly Choice[], query: string): Choice[] {
  const q = query.trim().toLowerCase();
  return q === '' ? [...forms] : forms.filter((f) => f.label.toLowerCase().includes(q));
}

/** More forms ticked than the api takes in one save: Save is off, and the screen says why (M23-31). */
export const overLimit = (picked: readonly string[]): boolean => picked.length > MAX_PICKED;

/** Save needs at least one choice, and the api takes at most {@link MAX_PICKED}. */
export const canSave = (picked: readonly string[]): boolean =>
  picked.length > 0 && picked.length <= MAX_PICKED;

/** A Google Ads customer id is 10 digits, written with or without dashes (123-456-7890). */
export const validCustomer = (value: string): boolean =>
  /^\d{10}$/.test(value.replace(/[\s-]/g, ''));

/** The words of the choose step, by platform: the web's keys (`source.*` for Meta, `source.<platform>.*` for the others). */
export function wordsOf(platform: TwoPart) {
  if (platform === 'meta') {
    return {
      heading: t('integrations.source.pages'),
      none: t('integrations.source.noPages'),
      noneHint: t('integrations.source.noPagesHint'),
      loading: t('integrations.source.loadingPages'),
      saved: t('integrations.source.pageSaved'),
      connect: t('integrations.source.connectPage'),
      need: t('integrations.source.needPage'),
      noForms: t('integrations.source.noForms'),
      noFormsHint: t('integrations.source.noFormsHint'),
      loadFirst: t('integrations.source.error.loadPages'),
      loadForms: t('integrations.source.error.loadForms'),
      saveFirst: t('integrations.source.error.savePage'),
      saveForms: t('integrations.source.error.saveForms'),
      from: (name: string) => t('integrations.source.onPage', { page: name }),
    };
  }
  const own = {
    tiktok: {
      heading: t('integrations.source.tiktok.accounts'),
      none: t('integrations.source.tiktok.noAccounts'),
      noneHint: t('integrations.source.tiktok.noAccountsHint'),
      loading: t('integrations.source.tiktok.loadingAccounts'),
      saved: t('integrations.source.tiktok.accountSaved'),
      connect: t('integrations.source.tiktok.connectAccount'),
      need: t('integrations.source.tiktok.needAccount'),
      noForms: t('integrations.source.tiktok.noForms'),
      noFormsHint: t('integrations.source.tiktok.noFormsHint'),
      loadFirst: t('integrations.source.tiktok.error.loadAccounts'),
      loadForms: t('integrations.source.tiktok.error.loadForms'),
      saveFirst: t('integrations.source.tiktok.error.saveAccount'),
      saveForms: t('integrations.source.tiktok.error.saveForms'),
      from: (name: string) => t('integrations.source.tiktok.onAccount', { page: name }),
    },
    linkedin: {
      heading: t('integrations.source.linkedin.accounts'),
      none: t('integrations.source.linkedin.noAccounts'),
      noneHint: t('integrations.source.linkedin.noAccountsHint'),
      loading: t('integrations.source.linkedin.loadingAccounts'),
      saved: t('integrations.source.linkedin.accountSaved'),
      connect: t('integrations.source.linkedin.connectAccount'),
      need: t('integrations.source.linkedin.needAccount'),
      noForms: t('integrations.source.linkedin.noForms'),
      noFormsHint: t('integrations.source.linkedin.noFormsHint'),
      loadFirst: t('integrations.source.linkedin.error.loadAccounts'),
      loadForms: t('integrations.source.linkedin.error.loadForms'),
      saveFirst: t('integrations.source.linkedin.error.saveAccount'),
      saveForms: t('integrations.source.linkedin.error.saveForms'),
      from: (name: string) => t('integrations.source.linkedin.onAccount', { page: name }),
    },
    snapchat: {
      heading: t('integrations.source.snapchat.accounts'),
      none: t('integrations.source.snapchat.noAccounts'),
      noneHint: t('integrations.source.snapchat.noAccountsHint'),
      loading: t('integrations.source.snapchat.loadingAccounts'),
      saved: t('integrations.source.snapchat.accountSaved'),
      connect: t('integrations.source.snapchat.connectAccount'),
      need: t('integrations.source.snapchat.needAccount'),
      noForms: t('integrations.source.snapchat.noForms'),
      noFormsHint: t('integrations.source.snapchat.noFormsHint'),
      loadFirst: t('integrations.source.snapchat.error.loadAccounts'),
      loadForms: t('integrations.source.snapchat.error.loadForms'),
      saveFirst: t('integrations.source.snapchat.error.saveAccount'),
      saveForms: t('integrations.source.snapchat.error.saveForms'),
      from: (name: string) => t('integrations.source.snapchat.onAccount', { page: name }),
    },
  };
  return own[platform];
}

/** "3 forms saved", with the right word for one. */
export const formsSavedText = (n: number): string =>
  n === 1
    ? t('integrations.source.formsSavedOne')
    : t('integrations.source.formsSavedOther', { n });

// --- the fields step -----------------------------------------------------------------------------------------------

/** Where a form question can go, in the web's order. */
export const MAPPING_TARGETS: readonly MappingTarget[] = [
  'name',
  'phone',
  'email',
  'custom',
  'notes',
  'ignore',
];

export type Mapping = Record<string, MappingTarget>;

/** The mapping the api stored, with a value the app does not know read as a custom field (as the web does). */
export function readMapping(stored: Readonly<Record<string, string>>): Mapping {
  return Object.fromEntries(
    Object.entries(stored).map(([question, target]) => [
      question,
      (MAPPING_TARGETS as readonly string[]).includes(target)
        ? (target as MappingTarget)
        : 'custom',
    ]),
  );
}

export const targetOf = (mapping: Readonly<Mapping>, question: string): MappingTarget =>
  mapping[question] ?? 'custom';

export const targetLabel = (target: MappingTarget): string =>
  t(`integrations.mapping.target.${target}`);

/** True when the person changed anything from what was stored. */
export function mappingChanged(stored: Readonly<Mapping>, draft: Readonly<Mapping>): boolean {
  const keys = new Set([...Object.keys(stored), ...Object.keys(draft)]);
  for (const k of keys) if (targetOf(stored, k) !== targetOf(draft, k)) return true;
  return false;
}

// --- the way in, for a connection that was signed in on the web ------------------------------------------------------

/**
 * What a connector's screen offers for a connection that is signed in: the setup steps that need no new sign-in. Nothing
 * for one that is not connected or whose sign-in is broken (signing in from the phone is M16 S2). `forms` is how many forms
 * are connected, or null when that could not be read; Google has none until its first lead, so there the customer ID tells.
 */
export type SetupEntry = {
  platform: SetupPlatform;
  /** 'continue' = the account or the forms are still to be chosen ("Setup not finished"). */
  kind: 'change' | 'continue';
  /** Google with a customer ID: the link and key can be opened by themselves. */
  linkAndKey: boolean;
};

type EntryCard = Pick<HubCard, 'platform' | 'status' | 'connectEnabled' | 'accountLabel'>;

export function setupEntry(card: EntryCard, forms: number | null): SetupEntry | null {
  const { platform, status } = card;
  if (!isSetupPlatform(platform) || !card.connectEnabled) return null;
  if (status !== 'connected' && status !== 'needs_attention') return null;
  // Google's account line is "email · customer ID" once the ID is saved (googleSaveAccount).
  const unfinished =
    platform === 'google' ? !/ · \d{10}$/.test(card.accountLabel ?? '') : forms === 0;
  return {
    platform,
    kind: unfinished ? 'continue' : 'change',
    linkAndKey: platform === 'google' && !unfinished,
  };
}

/** The connected forms decide between Continue and Change for these; Google's own account line does. */
export const needsFormCount = (card: EntryCard): boolean =>
  card.platform !== 'google' && setupEntry(card, null) !== null;

// --- the choose step's state -----------------------------------------------------------------------------------------

/** True when the ticks differ from what is saved: leaving then asks first. */
export function choiceDirty(choices: readonly Choice[], picked: readonly string[]): boolean {
  const saved = new Set(savedForms(choices));
  return picked.length !== saved.size || picked.some((id) => !saved.has(id));
}

/** The list after these forms were saved: they are ticked for good now. */
export const markSaved = (choices: readonly Choice[], ids: readonly string[]): Choice[] =>
  choices.map((c) => (c.kind === 'form' && ids.includes(c.id) ? { ...c, saved: true } : c));

// --- failures ---------------------------------------------------------------------------------------------------------

/** The save may or may not have arrived: the answer was lost on the way. */
export const answerLost = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.kind === 'network' || error.kind === 'timeout' || error.kind === 'contract');

/** The connection or the form is not there any more. */
export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

/** The platform's reason in plain words (`details.reason`), when the catalog has words for it. */
export function reasonOf(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const reason = error.details?.reason;
  return typeof reason === 'string' ? reasonText(reason) : null;
}

/**
 * The sentence under a step's own title: the platform's reason, else what the app says for a lost connection, a refusal
 * or too many requests, else the web's general line. Never the app's "We could not load this": these follow a save too.
 */
export function problemDetail(error: unknown): string {
  const reason = reasonOf(error);
  if (reason) return reason;
  const own =
    answerLost(error) || (error instanceof ApiError && [403, 404, 429].includes(error.status));
  const said = own ? errorMessage(error) : '';
  return said && said !== t('states.error.generic') ? said : t('integrations.source.error.generic');
}
