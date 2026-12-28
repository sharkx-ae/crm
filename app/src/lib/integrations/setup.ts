import type { Choice } from '../../contracts/functions.ts';
import type { HubPlatform } from '../../contracts/hub.ts';
import type { MappingTarget } from '../../contracts/leads.ts';
import { t } from '../i18n/index.ts';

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

export type SetupStep = 'account' | 'forms' | 'fields' | 'customer' | 'webhook';

/** The steps of a platform, in order. Each is one pushed screen; "Step {n} of {total}" counts them. */
export const stepsOf = (platform: SetupPlatform): readonly SetupStep[] =>
  platform === 'google' ? ['customer', 'webhook', 'fields'] : ['account', 'forms', 'fields'];

export const stepNumber = (platform: SetupPlatform, step: SetupStep): number =>
  stepsOf(platform).indexOf(step) + 1;

export const stepLabel = (platform: SetupPlatform, step: SetupStep): string =>
  t('integrations.setup.step', { n: stepNumber(platform, step), total: stepsOf(platform).length });

/** The step after this one, or null after the last. */
export const stepAfter = (platform: SetupPlatform, step: SetupStep): SetupStep | null =>
  stepsOf(platform)[stepNumber(platform, step)] ?? null;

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
