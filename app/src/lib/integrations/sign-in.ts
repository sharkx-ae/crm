import type { HubCard } from '../../contracts/hub.ts';
import { ApiError } from '../api/error.ts';
import { saveErrorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';
import { reasonText, reconnectOnWeb } from './cards.ts';
import { type SetupPlatform, setupPlatformOf } from './setup.ts';

// Signing in to a platform from the app (M16 S2, M20 S3, S4). Pure: which phones may, what the verified link must look
// like, and every reason to refuse one. Nothing here writes a log: a link carries a one-time code.

/** The only domain the app takes a sign-in back from (M20 D1). app.json claims the same one. */
export const LINK_HOST = 'tech.sharkx.ae';
/** The verified address a platform's sign-in comes back to (M20 D3). Never yancrm://. */
export const returnAddress = (platform: SetupPlatform): string =>
  `https://${LINK_HOST}/api/oauth/${platform}/app`;

/**
 * M20 S4: iOS 17.4 and later, Android 12 (API 31) and later. An older phone cannot be sure that only our app is given
 * the link, so it is sent to the web.
 */
export function canSignInHere(os: string, version: string | number | undefined): boolean {
  if (os === 'android') return Number(version) >= 31;
  if (os !== 'ios') return false;
  const [major = 0, minor = 0] = String(version).split('.').map(Number);
  return major > 17 || (major === 17 && minor >= 4);
}

export type ReturnLink =
  /** Our verified address, to the letter. */
  | {
      kind: 'ours';
      platform: SetupPlatform;
      state: string | null;
      code: string | null;
      error: string | null;
    }
  /** Looks like a sign-in coming back but is not the verified address: ignored, and kept out of the screens' history. */
  | { kind: 'lookalike' }
  /** Any other link: the app's own business. */
  | { kind: 'other' };

const OURS = new RegExp(
  `^https://${LINK_HOST.replaceAll('.', '\\.')}/api/oauth/([a-z]+)/app(?:\\?([^#]*))?(?:#.*)?$`,
);
const SIGN_IN_PATH = /api(\/|%2f)oauth(\/|%2f)/i;

/** The value given once, or null. Given twice or badly encoded: `undefined`, and the whole link is refused. */
function param(query: string, name: string): string | null | undefined {
  const hits = query.split('&').filter((p) => p === name || p.startsWith(`${name}=`));
  if (hits.length > 1) return undefined;
  if (hits.length === 0) return null;
  try {
    return (
      decodeURIComponent((hits[0] as string).slice(name.length + 1).replaceAll('+', ' ')) || null
    );
  } catch {
    return undefined;
  }
}

export function readLink(url: string): ReturnLink {
  const hit = OURS.exec(url);
  const platform = hit ? setupPlatformOf(hit[1] as string) : null;
  if (hit && platform) {
    const query = hit[2] ?? '';
    const state = param(query, 'state');
    const code = param(query, 'code');
    const error = param(query, 'error');
    if (state !== undefined && code !== undefined && error !== undefined) {
      return { kind: 'ours', platform, state, code, error };
    }
  }
  return SIGN_IN_PATH.test(url) ? { kind: 'lookalike' } : { kind: 'other' };
}

/** The `state` inside the sign-in address the api gave, or null. Only an https address is ever opened. */
export function stateOf(oauthUrl: string | undefined): string | null {
  if (!oauthUrl?.startsWith('https://')) return null;
  const hit = /[?&]state=([^&#]+)/.exec(oauthUrl);
  if (!hit) return null;
  try {
    return decodeURIComponent(hit[1] as string);
  } catch {
    return null;
  }
}

/** A sign-in this app started and is waiting for. `state` is null until the api has answered. */
export type Waiting = {
  platform: SetupPlatform;
  userId: string;
  state: string | null;
};

export type Verdict =
  | { ok: true; body: { state: string; code?: string; error?: string } }
  | { ok: false };

/**
 * M20 S3: a link is accepted only for the sign-in under way, with exactly its state and platform, by the person who
 * started it, and only once (`spent` is the state already used).
 */
export function judgeLink(
  link: ReturnLink,
  waiting: Waiting | null,
  userId: string,
  spent?: string | null,
): Verdict {
  if (link.kind !== 'ours' || !waiting) return { ok: false };
  if (waiting.userId !== userId || waiting.platform !== link.platform) return { ok: false };
  if (waiting.state === null || link.state !== waiting.state || link.state === spent) {
    return { ok: false };
  }
  return {
    ok: true,
    body: {
      state: link.state,
      ...(link.code ? { code: link.code } : {}),
      ...(link.error ? { error: link.error.slice(0, 200) } : {}),
    },
  };
}

/** What the connector screen offers: nothing, a first sign-in, or signing in again where the web offers Reconnect. */
export function signInOffer(
  card: Pick<HubCard, 'platform' | 'status' | 'connectEnabled'>,
  o: { continues: boolean; unknown: boolean },
): 'connect' | 'reconnect' | null {
  if (!setupPlatformOf(card.platform) || !card.connectEnabled) return null;
  // While the accounts are being read, or could not be, and when a setup only has to be continued: no new sign-in.
  // One that needs attention is offered Reconnect beside Continue: its setup cannot be finished once the sign-in ends.
  if (o.unknown) return null;
  if (reconnectOnWeb(card)) return 'reconnect'; // broken or needing attention, as the web says
  if (o.continues) return null;
  return card.status === 'not_connected' ? 'connect' : null;
}

/** M16 S3: Google makes a new key at every sign-in and the old one stops at once: said before a Reconnect. */
export const warnsNewKey = (platform: SetupPlatform, kind: 'connect' | 'reconnect'): boolean =>
  platform === 'google' && kind === 'reconnect';

/** Where to go after a sign-in worked: the choose step, or after a Google Reconnect the new link and key. */
export function nextStep(platform: SetupPlatform, kind: 'connect' | 'reconnect') {
  if (kind === 'connect') return { pathname: '/setup-choose' as const, step: null };
  if (platform === 'google') return { pathname: '/setup-webhook' as const, step: null };
  return { pathname: '/setup-choose' as const, step: 'forms' };
}

/** The api's reason for a sign-in that did not work, in plain words. */
export function failureText(reason: string | null): string {
  if (reason === 'denied') return t('integrations.signIn.cancelled');
  if (reason === 'phone_sign_in_off') return t('integrations.hub.connectOnWeb');
  return reasonText(reason) ?? t('integrations.source.failed');
}

/** How one sign-in ended (`runSignIn`). */
export type Outcome =
  | { kind: 'connected' }
  | { kind: 'cancelled' }
  | { kind: 'failed'; reason: string | null }
  | { kind: 'notStarted' }
  | { kind: 'error'; error: unknown }
  /** The api's last answer did not arrive: it may have connected all the same. */
  | { kind: 'lost' }
  /** A second tap, or an answer after sign-out, another client project or another person: nothing happens. */
  | { kind: 'ignored' };

export type Problem = {
  text: string;
  /** Say "Nothing was changed." too: true, and not in the sentence already. */
  unchanged: boolean;
  /** The connector's card may not be right any more. */
  lookAgain: boolean;
  /** Trying again here cannot help: the web is the way. */
  onWeb: boolean;
};

/** What a sign-in that did not end well says, or null when it did (or there is nothing to tell). */
export function problemOf(outcome: Outcome): Problem | null {
  const plain = (text: string) => ({ text, unchanged: false, lookAgain: false, onWeb: false });
  switch (outcome.kind) {
    case 'connected':
    case 'ignored':
      return null;
    case 'cancelled':
      return plain(t('integrations.signIn.cancelled'));
    case 'notStarted':
      return plain(t('integrations.signIn.notStarted'));
    case 'lost':
      return { ...plain(t('integrations.signIn.lost')), lookAgain: true };
    case 'failed': {
      const text = failureText(outcome.reason);
      return { ...plain(text), unchanged: !/nothing was/i.test(text) };
    }
    case 'error': {
      const { error } = outcome;
      const reason = error instanceof ApiError ? error.details?.reason : undefined;
      if (reason === 'phone_sign_in_off') {
        return { ...plain(failureText(reason)), lookAgain: true, onWeb: true };
      }
      return plain(
        typeof reason === 'string'
          ? failureText(reason)
          : saveErrorMessage(error, t('integrations.source.failed')),
      );
    }
  }
}
