import { useSyncExternalStore } from 'react';
import { type ConnectionFilter, NO_CONNECTION_FILTER } from '../integrations/cards.ts';
import type { Waiting } from '../integrations/sign-in.ts';
import { setupStore } from './setup-store.ts';

// What the connectors screens share (M16 S1): a counter other screens bump when a connection was taken apart or a
// number deleted, so the lists ask again when they come back into view; and what the staff Connections list is
// showing (its tab and filters), which a filter sheet changes from its own route. In memory only (M0 decision 5): no
// lead, no key and no token is kept here. Emptied at sign-out and when the client project changes.
// Also the one sign-in under way (M16 S2): its state is kept here, in memory only, and goes with the session or project.
type Listener = () => void;
type State = { version: number; attention: 'needs' | 'all'; filter: ConnectionFilter };
const START: State = { version: 0, attention: 'needs', filter: NO_CONNECTION_FILTER };
let state: State = START;
const listeners = new Set<Listener>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};

/** `take` hands the flow the link that came back, or null when the sign-in was dropped. */
export type SignIn = Waiting & { take: (url: string | null) => void };
let signIn: SignIn | null = null;
/**
 * The sign-ins of this run that are over (used, cancelled or dropped), by state: their links may still arrive, also during
 * a later sign-in or for the next person, and never do anything (M20 S3). True: nobody was told yet that it ended.
 */
export const endedSignIns = new Map<string, boolean>();

const dropSignIn = (tell: boolean) => {
  const open = signIn;
  if (!open) return;
  signIn = null;
  // One whose link was already used may have connected: it is never called expired.
  if (open.state) endedSignIns.set(open.state, tell && !endedSignIns.has(open.state));
  open.take(null);
};

export const integrationsStore = {
  get: () => state,
  /** Something changed that the lists show: they ask again. */
  bump: () => set({ version: state.version + 1 }),
  setAttention: (attention: 'needs' | 'all') => set({ attention }),
  setFilter: (filter: ConnectionFilter) => set({ filter }),
  /** Starts a sign-in, or null while one is under way: a double tap opens one browser. */
  beginSignIn: (waiting: Waiting): SignIn | null => {
    if (signIn) return null;
    signIn = { ...waiting, take: () => undefined };
    return signIn;
  },
  signIn: (): SignIn | null => signIn,
  /** Whether this is still the sign-in under way: false after sign-out or another client project. */
  isSigningIn: (mine: SignIn): boolean => signIn === mine,
  endSignIn: (mine: SignIn) => {
    if (signIn !== mine) return;
    signIn = null;
    if (mine.state) endedSignIns.set(mine.state, false);
  },
  spend: (state: string) => {
    endedSignIns.set(state, false);
  },
  /** Another client project: the lists ask again and a half-edited mapping goes, but the Connections tab and filters stay,
   * because that list is about every client project (M23-32). */
  forProjectChange: () => {
    setupStore.clear(); // a half-edited mapping is not carried to another client project
    dropSignIn(true); // nor a sign-in started for the old one
    set({ version: state.version + 1 });
  },
  /** Sign-out: everything, including the tab and filters. */
  clear: () => {
    setupStore.clear(); // a half-edited mapping is not carried to the next person
    dropSignIn(false); // and no sign-in of the last person is finished by the next,
    for (const state of endedSignIns.keys()) endedSignIns.set(state, false); // nor spoken of to them
    set({ ...START, version: state.version + 1 });
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/** Why a sign-in link did nothing (M20 S3). */
export type LinkWord = 'notStarted' | 'expired';
let hear: ((why: LinkWord) => void) | null = null;
let unsaid: LinkWord | null = null;
/** Between the link, which arrives outside every screen, and the session, which knows whether anyone may be told. */
export const linkWords = {
  say: (why: LinkWord) => {
    if (hear) hear(why);
    else unsaid = why;
  },
  /** The session is not known yet: hold the last word. */
  wait: () => {
    hear = null;
  },
  hear: (listener: (why: LinkWord) => void) => {
    hear = listener;
    const why = unsaid;
    unsaid = null;
    if (why) listener(why);
  },
};

export const useIntegrations = () =>
  useSyncExternalStore(integrationsStore.subscribe, integrationsStore.get);
