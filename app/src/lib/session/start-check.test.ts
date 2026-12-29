import { describe, expect, it, vi } from 'vitest';
import type { Me } from '../../contracts/auth.ts';
import { ApiError } from '../api/error.ts';
import { type SessionEvent, type SessionState, sessionReducer } from './session-machine.ts';
import { createStartCheck } from './start-check.ts';

const me = (name: string) => ({ stage: 'active', name }) as unknown as Me;
const deferred = <T>() => {
  let resolve: (v: T) => void = () => undefined;
  let reject: (e: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const offline = new ApiError('INTERNAL', 0, { kind: 'network' });

// A phone with a session kept from before. `token` is what the api client would send.
function phone(kept: string | null = 'old') {
  const s = { state: { status: 'booting' } as SessionState, token: null as string | null, kept };
  const seen: string[] = [];
  const dispatch = (event: SessionEvent) => {
    s.state = sessionReducer(s.state, event);
    seen.push(s.state.status);
  };
  const api = { me: vi.fn(async () => me('old')) };
  const check = createStartCheck({
    stored: async () => s.kept,
    forget: async () => {
      s.kept = null;
    },
    use: (t) => {
      s.token = t;
    },
    me: () => api.me(),
    dispatch,
  });
  /** What a sign-in does when it is done (session-context.tsx). */
  const signIn = () => {
    check.supersede();
    s.token = 'new';
    s.kept = 'new';
    dispatch({ type: 'signedIn', me: me('new') });
  };
  return { s, seen, api, check, signIn };
}
const signedInAs = (s: { state: SessionState }) =>
  s.state.status === 'signedIn' ? (s.state.me as unknown as { name: string }).name : null;

describe('the check at the start of the app (M23-03)', () => {
  it('a good session goes on; no session asks to sign in without calling the api', async () => {
    const good = phone();
    await good.check.run();
    expect(signedInAs(good.s)).toBe('old');
    const none = phone(null);
    await none.check.run();
    expect(none.s.state.status).toBe('signedOut');
    expect(none.api.me).not.toHaveBeenCalled();
  });

  it('offline keeps the session, and Try again shows the start screen, never the sign-in form', async () => {
    const p = phone();
    p.api.me.mockRejectedValueOnce(offline);
    await p.check.run();
    expect(p.s).toMatchObject({ state: { status: 'bootError' }, token: 'old', kept: 'old' });
    const answer = deferred<Me>();
    p.api.me.mockReturnValueOnce(answer.promise);
    const again = p.check.retry();
    expect(p.s.state.status).toBe('booting');
    answer.resolve(me('old'));
    await again;
    expect(p.seen).toEqual(['bootError', 'booting', 'signedIn']);
  });

  it('a session that ended is forgotten, in memory and on the phone', async () => {
    const p = phone();
    p.api.me.mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 401));
    await p.check.run();
    expect(p.s).toMatchObject({ state: { status: 'signedOut' }, token: null, kept: null });
  });

  it.each([
    ['a late answer', (a: ReturnType<typeof deferred<Me>>) => a.resolve(me('old'))],
    [
      'a late 401',
      (a: ReturnType<typeof deferred<Me>>) => a.reject(new ApiError('UNAUTHENTICATED', 401)),
    ],
    ['a late failure', (a: ReturnType<typeof deferred<Me>>) => a.reject(offline)],
  ])('%s after a sign-in changes nothing for the person who signed in', async (_n, late) => {
    const p = phone();
    const answer = deferred<Me>();
    p.api.me.mockReturnValueOnce(answer.promise);
    const running = p.check.run();
    await vi.waitFor(() => expect(p.api.me).toHaveBeenCalled());
    p.signIn();
    late(answer);
    await running;
    expect(p.s).toMatchObject({ token: 'new', kept: 'new' });
    expect(signedInAs(p.s)).toBe('new');
  });

  it('an answer dropped by the api client (stale) says and forgets nothing', async () => {
    const p = phone();
    p.api.me.mockRejectedValueOnce(new ApiError('INTERNAL', 0, { kind: 'stale' }));
    await p.check.run();
    expect(p.seen).toEqual([]);
    expect(p.s.kept).toBe('old');
  });

  it('a sign-in while the phone is still being read is not replaced by the old session', async () => {
    const p = phone();
    const running = p.check.run();
    p.signIn();
    await running;
    expect(p.s.token).toBe('new');
    expect(p.api.me).not.toHaveBeenCalled();
  });
});
