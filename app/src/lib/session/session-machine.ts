import type { Me } from '../../contracts/auth.ts';

// The session as a state machine, free of React so it can be tested. One place decides which screen the person is on.
//   booting     reading the Keychain / Keystore and asking the api whether the token is still good
//   bootError   the api could not be reached at launch: keep the token, offer Retry
//   signedOut   no session (`notice` says why: the session ended)
//   code        password accepted, the emailed code is next (a pending session)
//   signedIn    an active session
export type SessionState =
  | { status: 'booting' }
  | { status: 'bootError' }
  | { status: 'signedOut'; notice?: 'expired' }
  | { status: 'code'; maskedEmail: string; expiresAt: string }
  | { status: 'signedIn'; me: Me };

export type SessionEvent =
  | { type: 'restored'; me: Me | null }
  | { type: 'bootFailed' }
  | { type: 'retrying' }
  | { type: 'needCode'; maskedEmail: string; expiresAt: string }
  | { type: 'codeSent'; expiresAt: string }
  | { type: 'signedIn'; me: Me }
  | { type: 'expired' }
  | { type: 'signedOut' };

export function sessionReducer(state: SessionState, event: SessionEvent): SessionState {
  switch (event.type) {
    case 'restored':
      // A pending session is never restored: the code step starts again from the password.
      return event.me && event.me.stage === 'active'
        ? { status: 'signedIn', me: event.me }
        : { status: 'signedOut' };
    case 'bootFailed':
      return { status: 'bootError' };
    case 'retrying':
      // "Try again": the start screen again while the old session is checked, never the sign-in form (M23-03).
      return state.status === 'bootError' ? { status: 'booting' } : state;
    case 'needCode':
      return { status: 'code', maskedEmail: event.maskedEmail, expiresAt: event.expiresAt };
    case 'codeSent':
      return state.status === 'code' ? { ...state, expiresAt: event.expiresAt } : state;
    case 'signedIn':
      return { status: 'signedIn', me: event.me };
    case 'expired':
      // Only a signed-in person is told the session ended; a failed sign-in is not an expiry.
      return state.status === 'signedIn' || state.status === 'code'
        ? { status: 'signedOut', notice: 'expired' }
        : state;
    case 'signedOut':
      return { status: 'signedOut' };
    default:
      return state;
  }
}

/** The screen a state belongs on, so the router never has to guess. */
export function homeFor(state: SessionState): '/sign-in' | '/code' | '/overview' | null {
  switch (state.status) {
    case 'signedOut':
      return '/sign-in';
    case 'code':
      return '/code';
    case 'signedIn':
      return '/overview';
    default:
      return null; // still booting
  }
}

export const isStaffRole = (me: Me) => me.role !== 'client';
