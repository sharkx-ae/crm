import { describe, expect, it } from 'vitest';
import type { Me } from '../../contracts/auth.ts';
import { homeFor, type SessionState, sessionReducer } from './session-machine.ts';

const me = (over: Partial<Me> = {}): Me => ({
  userId: '00000000-0000-4000-8000-000000000001',
  role: 'client',
  projectIds: ['00000000-0000-4000-8000-000000000002'],
  locale: 'en',
  stage: 'active',
  name: 'A',
  email: 'a@example.com',
  ...over,
});
const run = (state: SessionState, ...events: Parameters<typeof sessionReducer>[1][]) =>
  events.reduce(sessionReducer, state);

describe('sessionReducer', () => {
  it('boots into signed in only for an active session', () => {
    expect(run({ status: 'booting' }, { type: 'restored', me: me() })).toEqual({
      status: 'signedIn',
      me: me(),
    });
    expect(run({ status: 'booting' }, { type: 'restored', me: null })).toEqual({
      status: 'signedOut',
    });
    // a pending session is never resumed: the person starts again from the password
    expect(
      run({ status: 'booting' }, { type: 'restored', me: me({ stage: 'pending_2fa' }) }),
    ).toEqual({
      status: 'signedOut',
    });
  });

  it('keeps the token and offers Retry when the api cannot be reached at launch', () => {
    expect(run({ status: 'booting' }, { type: 'bootFailed' })).toEqual({ status: 'bootError' });
  });

  // M23-03: after "Try again" the old session is still being checked (up to 10 s). The sign-in form must not show meanwhile.
  it('Try again goes back to the start screen, not to sign-in, while the old session is checked', () => {
    expect(run({ status: 'bootError' }, { type: 'retrying' })).toEqual({ status: 'booting' });
    expect(homeFor(run({ status: 'bootError' }, { type: 'retrying' }))).toBeNull();
  });

  it('retrying does nothing outside the start error', () => {
    const out = { status: 'signedOut' } as const;
    expect(run(out, { type: 'retrying' })).toEqual(out);
  });

  it('password → code → signed in, and a resend only moves the expiry', () => {
    const s = run(
      { status: 'signedOut' },
      { type: 'needCode', maskedEmail: 'a•••@x.com', expiresAt: 't1' },
      { type: 'codeSent', expiresAt: 't2' },
    );
    expect(s).toEqual({ status: 'code', maskedEmail: 'a•••@x.com', expiresAt: 't2' });
    expect(run(s, { type: 'signedIn', me: me() })).toMatchObject({ status: 'signedIn' });
  });

  it('a resend does nothing outside the code step', () => {
    const out: SessionState = { status: 'signedOut' };
    expect(run(out, { type: 'codeSent', expiresAt: 't' })).toBe(out);
  });

  it('expiry sends a signed-in person (or one at the code step) to sign-in with a notice', () => {
    expect(run({ status: 'signedIn', me: me() }, { type: 'expired' })).toEqual({
      status: 'signedOut',
      notice: 'expired',
    });
    expect(
      run({ status: 'code', maskedEmail: 'm', expiresAt: 't' }, { type: 'expired' }),
    ).toMatchObject({ notice: 'expired' });
  });

  it('a 401 on a failed sign-in is not a session expiry', () => {
    const out: SessionState = { status: 'signedOut' };
    expect(run(out, { type: 'expired' })).toBe(out);
  });

  it('sign-out clears the notice too', () => {
    expect(run({ status: 'signedOut', notice: 'expired' }, { type: 'signedOut' })).toEqual({
      status: 'signedOut',
    });
  });
});

describe('homeFor', () => {
  it('maps each state to its screen, and nothing while booting', () => {
    expect(homeFor({ status: 'booting' })).toBeNull();
    expect(homeFor({ status: 'bootError' })).toBeNull();
    expect(homeFor({ status: 'signedOut' })).toBe('/sign-in');
    expect(homeFor({ status: 'code', maskedEmail: 'm', expiresAt: 't' })).toBe('/code');
    expect(homeFor({ status: 'signedIn', me: me() })).toBe('/overview');
  });
});
