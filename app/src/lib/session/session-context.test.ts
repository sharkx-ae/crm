import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../../contracts/auth.ts';
import { pushState } from '../push/push-state.ts';
import { type El, mount } from '../testing/hooks.ts';
import { SessionProvider, type useSession } from './session-context.tsx';
import { DEVICE_KEY, TOKEN_KEY } from './token-store.ts';

// The provider itself, with the phone's safe storage and the network replaced.
const safe = vi.hoisted(() => new Map<string, string>());
/** Reading the kept session waits for this. */
const slow = vi.hoisted(() => ({ read: Promise.resolve() }));
vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (k: string) => {
    const value = safe.get(k) ?? null;
    if (k === 'yan.session') await slow.read;
    return value;
  },
  setItemAsync: async (k: string, v: string) => void safe.set(k, v),
  deleteItemAsync: async (k: string) => void safe.delete(k),
}));
vi.mock('../env.ts', () => ({
  getEnv: () => ({ apiUrl: 'https://api.example.com', devBypass: true }),
}));

const token = (c: string) => c.repeat(43);
const [OLD, NEW] = [token('o'), token('n')];
const at = '2026-12-28T10:00:00.000Z';
const me = (id: number, name: string) =>
  ({
    stage: 'active',
    userId: `00000000-0000-4000-8000-00000000000${id}`,
    name,
    email: 'person@example.com',
    role: 'manager',
    projectIds: [],
    locale: 'en',
  }) satisfies Me;

type Call = {
  path: string;
  bearer: string | null;
  answer: (body: unknown, status?: number) => void;
  fail: () => void;
};
let calls: Call[] = [];
beforeEach(() => {
  safe.clear();
  calls = [];
  pushState.set(null);
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    return new Promise<Response>((resolve, reject) => {
      calls.push({
        path: `${init.method} ${url.split('/m/v1')[1]}`,
        bearer: headers.authorization?.replace('Bearer ', '') ?? null,
        fail: () => reject(new Error('offline')),
        answer: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status })),
      });
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

const call = (path: string) =>
  vi.waitFor(() => {
    const found = calls.find((c) => c.path === path);
    if (!found) throw new Error(`no ${path} yet`);
    return found;
  });
const settle = () => new Promise((r) => setTimeout(r, 0));
const open = () => {
  const provider = mount(() => SessionProvider({ children: null }) as unknown as El);
  return () => provider.now().props.value as ReturnType<typeof useSession>;
};
const name = (s: ReturnType<typeof useSession>) =>
  s.state.status === 'signedIn' ? s.state.me.name : s.state.status;
const signedIn = async () => {
  safe.set(TOKEN_KEY, OLD);
  const now = open();
  (await call('GET /me')).answer(me(1, 'Old'));
  await vi.waitFor(() => expect(name(now())).toBe('Old'));
  calls = [];
  return now;
};

describe('a sign-in while the start check is still on its way (M23-03)', () => {
  it('the check answers late, with a person or a 401: the one who signed in stays', async () => {
    for (const late of [
      (c: Call) => c.answer(me(1, 'Old')),
      (c: Call) => c.answer({ error: { code: 'UNAUTHENTICATED' } }, 401),
    ]) {
      calls = [];
      safe.set(TOKEN_KEY, OLD);
      const now = open();
      const check = await call('GET /me');
      expect(check.bearer).toBe(OLD);
      const signing = now().signIn('new@example.com', 'secret');
      (await call('POST /auth/login')).answer({
        stage: 'active',
        sessionToken: NEW,
        expiresAt: at,
        me: me(2, 'New'),
      });
      await signing;
      late(check);
      await settle();
      expect(name(now())).toBe('New');
      expect(safe.get(TOKEN_KEY)).toBe(NEW);
    }
  });

  it.each([
    [
      'with a password',
      (s: ReturnType<typeof useSession>) => s.signIn('new@example.com', 'secret'),
    ],
    ['with the development button', (s: ReturnType<typeof useSession>) => s.devSignIn('staff')],
  ])(
    'a phone slow to read the old session never replaces a sign-in made meanwhile, %s',
    async (_n, go) => {
      let read = () => {};
      slow.read = new Promise((resolve) => {
        read = resolve;
      });
      safe.set(TOKEN_KEY, OLD);
      const now = open();
      const signing = go(now());
      const login = await vi.waitFor(() => {
        if (!calls[0]) throw new Error('no sign-in yet');
        return calls[0];
      });
      const active = { stage: 'active', sessionToken: NEW, expiresAt: at, me: me(2, 'New') };
      if (login.path === 'POST /auth/login') {
        read(); // already while the api checks the password
        await settle();
        expect(calls).toHaveLength(1);
        login.answer(active);
      } else {
        login.answer(active);
        await signing;
        read();
      }
      await signing;
      await settle();
      expect(calls).toHaveLength(1);
      expect(name(now())).toBe('New');
    },
  );

  it('Try again shows the start screen and checks again', async () => {
    safe.set(TOKEN_KEY, OLD);
    const now = open();
    (await call('GET /me')).fail();
    await vi.waitFor(() => expect(now().state.status).toBe('bootError'));
    calls = [];
    now().retryBoot();
    expect(now().state.status).toBe('booting');
    (await call('GET /me')).answer(me(1, 'Old'));
    await vi.waitFor(() => expect(name(now())).toBe('Old'));
  });
});

describe('sign-out (M23-46)', () => {
  it('the session goes from the phone at once, and nothing is sent with it afterwards', async () => {
    const now = await signedIn();
    safe.set(DEVICE_KEY, token('d'));
    await now().signOut(); // the logout call has no answer yet: signing out never waits for the network
    expect(now().state.status).toBe('signedOut');
    expect(safe.has(TOKEN_KEY)).toBe(false);
    expect(safe.get(DEVICE_KEY)).toBe(token('d')); // the trusted device stays trusted
    expect((await call('POST /auth/logout')).bearer).toBe(OLD);
    calls = [];
    void now()
      .api.me()
      .catch(() => undefined);
    expect((await call('GET /me')).bearer).toBeNull();
  });

  it('takes this phone off the push list first, while the session still works', async () => {
    const now = await signedIn();
    pushState.set('ExponentPushToken[x]');
    await now().signOut();
    expect(calls.map((c) => c.bearer)).toEqual([OLD, OLD]);
    expect(calls[1]?.path).toBe('POST /auth/logout');
    expect(pushState.get()).toBeNull();
  });

  it('a session the api ended goes from memory and from the phone too', async () => {
    const now = await signedIn();
    void now()
      .api.projects()
      .catch(() => undefined);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0]?.answer({ error: { code: 'UNAUTHENTICATED' } }, 401);
    await vi.waitFor(() => expect(now().state).toEqual({ status: 'signedOut', notice: 'expired' }));
    expect(safe.has(TOKEN_KEY)).toBe(false);
  });
});
