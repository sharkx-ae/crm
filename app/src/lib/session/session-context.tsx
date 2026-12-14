import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import type { Role } from '../../contracts/common.ts';
import type { Session } from '../../contracts/session.ts';
import { tabsFor } from './role-tabs.ts';

// M1 holds the session in memory only and has no way to sign in (that is M2: password, emailed code, bearer
// token in Keychain / Keystore). In development a build can preview the shell as a client or as staff.
type SessionState = { status: 'signedOut' } | { status: 'signedIn'; session: Session };

type SessionApi = {
  state: SessionState;
  /** Development only: look at the shell as a role, without a backend. */
  previewAs: (role: Role) => void;
  signOut: () => void;
};

const PREVIEW_USER = '00000000-0000-4000-8000-000000000001';
const PREVIEW_PROJECT = '00000000-0000-4000-8000-000000000002';

const SessionContext = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'signedOut' });
  const previewAs = useCallback((role: Role) => {
    if (!__DEV__) return;
    setState({
      status: 'signedIn',
      session: {
        userId: PREVIEW_USER,
        role,
        projectIds: role === 'client' ? [PREVIEW_PROJECT] : [],
        locale: 'en',
        stage: 'active',
      },
    });
  }, []);
  const signOut = useCallback(() => setState({ status: 'signedOut' }), []);
  const value = useMemo(() => ({ state, previewAs, signOut }), [state, previewAs, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionApi {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession needs <SessionProvider>');
  return ctx;
}

/** The tabs of the signed-in role; empty when signed out. */
export function useTabs() {
  const { state } = useSession();
  return state.status === 'signedIn' ? tabsFor(state.session.role) : [];
}
