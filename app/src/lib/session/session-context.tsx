import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import type { ActiveSessionResponse } from '../../contracts/auth.ts';
import { ApiError, createApiClient } from '../api/client.ts';
import { createEndpoints, type Endpoints } from '../api/endpoints.ts';
import { isStale } from '../api/error.ts';
import { latestGate } from '../data/latest-gate.ts';
import { getEnv } from '../env.ts';
import { pushState } from '../push/push-state.ts';
import { secureDeviceStore, secureTokenStore } from './secure-token-store.ts';
import { type SessionState, sessionReducer } from './session-machine.ts';

// The phone's session (M2). The token is the same opaque session token web keeps in its cookie; here it lives in the
// Keychain / Keystore, and in memory while the app runs. The rules (12 h idle, 7 d absolute, rotation, revoke on
// password change) are the api's: this file only carries the token and reacts to a 401.
type SessionApi = {
  state: SessionState;
  api: Endpoints;
  signIn: (email: string, password: string) => Promise<void>;
  /** Development only (EXPO_PUBLIC_DEV_BYPASS): sign in as a seeded user, no password. */
  devSignIn: (as: 'client' | 'staff') => Promise<void>;
  verifyCode: (code: string, trustDevice: boolean) => Promise<void>;
  resendCode: () => Promise<void>;
  signOut: () => Promise<void>;
  /** After a failed launch (api unreachable): try to restore the session again. */
  retryBoot: () => void;
  /** Hear about every 404 the api answers (M10 S8). Returns the function that stops listening. */
  onNotFound: (listener: () => void) => () => void;
};

const SessionContext = createContext<SessionApi | null>(null);

/** The launch session check: long enough for a slow mobile network, short enough that a wrong address or no network
 * reaches the error screen quickly. */
const BOOT_TIMEOUT_MS = 10_000;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(sessionReducer, { status: 'booting' });
  const token = useRef<string | null>(null);
  const notFoundListeners = useRef(new Set<() => void>());

  const api = useMemo(
    () =>
      createEndpoints(
        createApiClient({
          baseUrl: getEnv().apiUrl,
          getToken: () => token.current,
          onNotFound: () => {
            for (const l of notFoundListeners.current) l();
          },
          onUnauthorized: () => {
            token.current = null;
            void secureTokenStore.clear();
            dispatch({ type: 'expired' });
          },
        }),
      ),
    [],
  );

  // Only the latest start-up check may decide what is shown: a sign-in made meanwhile ends an older check (M23-03).
  const bootGate = useRef(latestGate()).current;
  const boot = useCallback(async () => {
    const mine = bootGate.next();
    const stored = await secureTokenStore.get();
    if (!bootGate.isLatest(mine)) return;
    if (!stored) {
      dispatch({ type: 'restored', me: null });
      return;
    }
    token.current = stored;
    try {
      const me = await api.me({ timeoutMs: BOOT_TIMEOUT_MS });
      if (bootGate.isLatest(mine)) dispatch({ type: 'restored', me });
    } catch (e) {
      if (isStale(e) || !bootGate.isLatest(mine)) return; // the person signed in or out meanwhile: this check is of a session that is gone
      if (e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout')) {
        dispatch({ type: 'bootFailed' }); // keep the token: the person is probably just offline
        return;
      }
      token.current = null;
      await secureTokenStore.clear();
      dispatch({ type: 'restored', me: null });
    }
  }, [api, bootGate]);

  useEffect(() => {
    void boot();
  }, [boot]);

  const finish = useCallback(
    async (res: ActiveSessionResponse) => {
      bootGate.next(); // an older start-up check no longer counts
      token.current = res.sessionToken;
      await secureTokenStore.set(res.sessionToken);
      if (res.deviceToken) await secureDeviceStore.set(res.deviceToken);
      dispatch({ type: 'signedIn', me: res.me });
    },
    [bootGate],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      bootGate.next(); // a start-up check still on its way no longer counts
      const device = await secureDeviceStore.get();
      const res = await api.login({ email, password }, device ?? undefined);
      token.current = res.sessionToken; // the pending token is the bearer for the code step
      if (res.stage === 'pending_2fa') {
        dispatch({ type: 'needCode', maskedEmail: res.maskedEmail, expiresAt: res.expiresAt });
      } else {
        await finish(res);
      }
    },
    [api, finish, bootGate],
  );

  const devSignIn = useCallback(
    async (as: 'client' | 'staff') => {
      if (!getEnv().devBypass) throw new Error('dev sign-in is off');
      await finish(await api.devLogin(as));
    },
    [api, finish],
  );

  const verifyCode = useCallback(
    async (code: string, trustDevice: boolean) => finish(await api.verifyCode(code, trustDevice)),
    [api, finish],
  );

  const resendCode = useCallback(async () => {
    const res = await api.resendCode();
    dispatch({ type: 'codeSent', expiresAt: res.expiresAt });
  }, [api]);

  // Signing out is immediate on the phone: the person must never wait for the network to be signed out (the first
  // phone test showed a button that looked dead while the logout call stalled on a hotspot). The server's copy of the
  // session is revoked in the background; the client reads the token synchronously when the call starts, so clearing
  // it on the next line does not affect that request. If it fails the session simply expires on the server.
  const signOut = useCallback(async () => {
    // Remove this phone's push registration first, while the session still works; the client reads the token
    // synchronously when each call starts, so clearing it on the next lines does not affect them.
    // Whatever the push switch says: a token this run registered must never stay on the account that just signed out.
    const push = pushState.get();
    if (push) void api.removeDevice(push).catch(() => undefined);
    pushState.set(null);
    void api.logout().catch(() => undefined);
    token.current = null;
    dispatch({ type: 'signedOut' });
    await secureTokenStore.clear().catch(() => undefined);
  }, [api]);

  const retryBoot = useCallback(() => {
    dispatch({ type: 'retrying' }); // the start screen again, while the old session is checked (M23-03)
    void boot();
  }, [boot]);

  const onNotFound = useCallback((listener: () => void) => {
    notFoundListeners.current.add(listener);
    return () => {
      notFoundListeners.current.delete(listener);
    };
  }, []);

  const value = useMemo(
    () => ({
      state,
      api,
      signIn,
      devSignIn,
      verifyCode,
      resendCode,
      signOut,
      retryBoot,
      onNotFound,
    }),
    [state, api, signIn, devSignIn, verifyCode, resendCode, signOut, retryBoot, onNotFound],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionApi {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession needs <SessionProvider>');
  return ctx;
}

/** The signed-in person; throws when called outside a signed-in screen (RequireSession guards those). */
export function useMe() {
  const { state } = useSession();
  if (state.status !== 'signedIn') throw new Error('useMe needs a signed-in session');
  return state.me;
}
