import { isSessionOver } from '../api/error.ts';
import { endedSignIns, integrationsStore } from '../data/integrations-store.ts';
import { answerLost, type SetupPlatform } from './setup.ts';
import { judgeLink, type Outcome, readLink, returnAddress, stateOf } from './sign-in.ts';

// One sign-in from the first tap to the api's answer (M16 S2, M20 S3). The link can come back two ways, from the sign-in
// window itself or from the phone opening the app (Android): whichever is first is used, once.

/** After the window closes, how long a link may still arrive before this counts as cancelled (Android's order). */
export const LINK_GRACE_MS = 1000;

const isOver = (url: string) => {
  const link = readLink(url);
  return link.kind === 'ours' && link.state !== null && endedSignIns.has(link.state);
};

export async function runSignIn(o: {
  platform: SetupPlatform;
  projectId: string;
  userId: string;
  connect: () => Promise<{ oauthUrl?: string | undefined }>;
  open: (url: string, returnTo: string) => Promise<{ type: string; url?: string }>;
  complete: (body: {
    state: string;
    code?: string;
    error?: string;
  }) => Promise<{ connected: boolean; reason: string | null; projectId: string | null }>;
  wait?: (ms: number) => Promise<unknown>;
}): Promise<Outcome> {
  const wait = o.wait ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  // Taken before the first await, so a second tap finds it.
  const mine = integrationsStore.beginSignIn({
    platform: o.platform,
    userId: o.userId,
    state: null,
  });
  if (!mine) return { kind: 'ignored' };
  const gone = () => !integrationsStore.isSigningIn(mine);
  let sent = false;
  try {
    const { oauthUrl } = await o.connect();
    if (gone()) return { kind: 'ignored' };
    const state = stateOf(oauthUrl);
    if (!state || !oauthUrl) return { kind: 'failed', reason: null };
    mine.state = state;
    const linked = new Promise<string | null>((done) => {
      mine.take = done;
    });
    const returned = o.open(oauthUrl, returnAddress(o.platform)).then(async (r) => {
      // Android hands over any link of this platform. One of an earlier try, finished in the tab it left open, counts as
      // coming back without a link: it is never completed, and the link of this sign-in may still follow.
      if (r.type === 'success' && r.url && !isOver(r.url)) return r.url;
      await wait(LINK_GRACE_MS);
      return null;
    });
    returned.catch(() => undefined); // the link may win the race: a later failure of the window is nothing to report
    const url = await Promise.race([linked, returned]);
    if (gone()) return { kind: 'ignored' };
    if (url === null) return { kind: 'cancelled' };
    const verdict = judgeLink(
      readLink(url),
      mine,
      o.userId,
      endedSignIns.has(state) ? state : null,
    );
    if (!verdict.ok) return { kind: 'notStarted' };
    integrationsStore.spend(state);
    sent = true;
    const res = await o.complete(verdict.body);
    if (gone()) return { kind: 'ignored' };
    if (res.connected) return { kind: 'connected' };
    if (res.reason !== 'denied') return { kind: 'failed', reason: res.reason };
    // The api says `denied` for two things. With a project: the platform's own Cancel. Without one: it did not accept the
    // state, as after its ten minutes, and that was no cancelling.
    return res.projectId ? { kind: 'cancelled' } : { kind: 'failed', reason: 'code_expired' };
  } catch (error) {
    if (gone() || isSessionOver(error)) return { kind: 'ignored' };
    return sent && answerLost(error) ? { kind: 'lost' } : { kind: 'error', error };
  } finally {
    integrationsStore.endSignIn(mine);
  }
}

/**
 * Every link the phone opens the app with passes here (`app/+native-intent.ts`). A sign-in link is handed to the sign-in
 * under way, or refused with words, and is never turned into a screen: its code must not enter the navigation history.
 * Returns the address the router may go to. `initial`: the link started the app.
 */
export function takeReturnLink(
  url: string,
  initial: boolean,
  say: (why: 'notStarted' | 'expired') => void,
): string {
  const link = readLink(url);
  if (link.kind === 'other') return url;
  const nowhere = initial ? '/' : '';
  if (link.kind === 'lookalike') return nowhere;
  const waiting = integrationsStore.signIn();
  if (waiting?.state && waiting.state === link.state && waiting.platform === link.platform) {
    waiting.take(url);
  } else if (link.state !== null && endedSignIns.has(link.state)) {
    // Ours, but over. Only one dropped for another client project was not spoken of yet.
    if (endedSignIns.get(link.state)) {
      integrationsStore.spend(link.state); // once
      say('expired');
    }
  } else {
    // Started the app with nothing kept: the app was closed while the person signed in.
    say(initial && !waiting ? 'expired' : 'notStarted');
  }
  return nowhere;
}
