import type { Choice } from '../../contracts/functions.ts';
import type { HubCard, HubPlatform } from '../../contracts/hub.ts';
import type { MappingTarget } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { saveErrorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';
import { canDisconnect, reasonText } from './cards.ts';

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

export type ChooseStage = 'account' | 'forms';

/**
 * Which part of the choose step the api's answer is for. Only Meta's answer says it (`stage`). TikTok, LinkedIn and
 * Snapchat answer with accounts or with forms, and an EMPTY answer means either "no account" or "this account has no form":
 * `accountSaved` tells the two apart, as the web's `pageSaved` does.
 */
export function stageOf(
  res: { choices: readonly Choice[]; stage?: ChooseStage | undefined },
  accountSaved = false,
): ChooseStage {
  if (res.stage) return res.stage;
  if (res.choices.some((c) => c.kind === 'form')) return 'forms';
  return accountSaved && res.choices.length === 0 ? 'forms' : 'account';
}

/**
 * Is the account connected already? The answer says so itself, except TikTok's, LinkedIn's and Snapchat's EMPTY one: it is
 * "no account" and "this account has no form" alike, so only then the card is read.
 */
export async function accountConnected(
  res: { choices: readonly Choice[]; stage?: ChooseStage | undefined },
  isConnected: () => Promise<boolean>,
): Promise<boolean> {
  if (stageOf(res) === 'forms') return true;
  if (res.stage || res.choices.length > 0) return false;
  return isConnected();
}

/**
 * After a save of the account that did not end well: is the account connected all the same (the answer was lost, or someone
 * else connected it meanwhile)? Then sending it again is refused, because the api now reads the id as a form's. Returns the
 * forms part to show, or null when the account is still to be chosen.
 */
export async function connectedMeanwhile<
  R extends { choices: readonly Choice[]; stage?: ChooseStage | undefined },
>(o: { choices: () => Promise<R>; isConnected: () => Promise<boolean> }): Promise<R | null> {
  const res = await o.choices();
  return (await accountConnected(res, o.isConnected)) ? res : null;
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

/**
 * What one save sends: the ticked forms that are not connected yet. The connected ones stay whatever is sent, and they cannot
 * be unticked, so counting them against the limit would block a Page with 50 connected forms for good.
 */
export const newlyPicked = (choices: readonly Choice[], picked: readonly string[]): string[] => {
  const saved = new Set(savedForms(choices));
  return picked.filter((id) => !saved.has(id));
};

/** More forms ticked than the api takes in one save: Save is off, and the screen says why (M23-31). */
export const overLimit = (picked: readonly string[]): boolean => picked.length > MAX_PICKED;

/** Save needs at least one choice, and the api takes at most {@link MAX_PICKED} new ones. */
export const canSave = (picked: readonly string[], fresh = picked): boolean =>
  picked.length > 0 && !overLimit(fresh);

/**
 * A Google Ads customer id is 10 digits, written with or without dashes or spaces (123-456-7890). The digits alone are sent:
 * the api takes dashes out but not spaces.
 */
export const customerDigits = (value: string): string => value.replace(/[\s-]/g, '');
export const validCustomer = (value: string): boolean => /^\d{10}$/.test(customerDigits(value));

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
 * for one whose sign-in is broken or missing (signing in from the phone is M16 S2). `forms` is how many forms are connected,
 * or null when that could not be read; Google has none until its first lead, so there the customer ID tells.
 * Meta, TikTok, LinkedIn and Snapchat stay `not_connected` until the account is chosen: `accountsWaiting` says that the
 * api holds a sign-in with accounts to choose from (the web's card says "Setup not finished" then too).
 */
export type SetupEntry = {
  platform: SetupPlatform;
  /** Where the choose screen starts: the account is still to be chosen, or it is saved and its forms are next. */
  step: ChooseStage;
  /** 'continue' = the account or the forms are still to be chosen ("Setup not finished"). */
  kind: 'change' | 'continue';
  /** Google with a customer ID: the link and key can be opened by themselves. */
  linkAndKey: boolean;
};

type EntryCard = Pick<HubCard, 'platform' | 'status' | 'connectEnabled' | 'accountLabel'>;

export function setupEntry(
  card: EntryCard,
  forms: number | null,
  accountsWaiting = false,
): SetupEntry | null {
  const { platform, status } = card;
  if (!isSetupPlatform(platform) || !card.connectEnabled) return null;
  if (needsAccountCheck(card)) {
    return accountsWaiting
      ? { platform, step: 'account', kind: 'continue', linkAndKey: false }
      : null;
  }
  if (status !== 'connected' && status !== 'needs_attention') return null;
  // Google's account line is "email · customer ID" once the ID is saved (googleSaveAccount).
  const unfinished =
    platform === 'google' ? !/ · \d{10}$/.test(card.accountLabel ?? '') : forms === 0;
  return {
    platform,
    step: platform === 'google' ? 'account' : 'forms',
    kind: unfinished ? 'continue' : 'change',
    linkAndKey: platform === 'google' && !unfinished,
  };
}

/** The connected forms decide between Continue and Change for these; Google's own account line does. */
export const needsFormCount = (card: EntryCard): boolean =>
  card.platform !== 'google' && setupEntry(card, null) !== null;

/** Not connected, but perhaps signed in on the web with the account still to choose: only the api's list can tell. */
export const needsAccountCheck = (
  card: Pick<HubCard, 'platform' | 'status' | 'connectEnabled'>,
): boolean =>
  isSetupPlatform(card.platform) &&
  card.platform !== 'google' && // Google is connected from its sign-in on
  card.connectEnabled &&
  card.status === 'not_connected';

/** Disconnect is offered for a connection, and, as on the web, for one whose setup was left before the account. */
export const offersDisconnect = (
  card: Pick<HubCard, 'platform' | 'status'>,
  entry: SetupEntry | null,
): boolean => canDisconnect(card) || entry !== null;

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

/**
 * Reasons whose answer is a fresh sign-in, not a retry: the web's list, and `code_expired`, which TikTok, LinkedIn and
 * Snapchat answer when the stored sign-in is refused ("Try again" alone would never help there).
 */
const SIGN_IN_REASONS = new Set(['signin_expired', 'page_access_lost', 'code_expired']);

export const needsSignIn = (error: unknown): boolean =>
  error instanceof ApiError &&
  typeof error.details?.reason === 'string' &&
  SIGN_IN_REASONS.has(error.details.reason);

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
  const general = t('integrations.source.error.generic');
  return own ? saveErrorMessage(error, general) || general : general;
}
