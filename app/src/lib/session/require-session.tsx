import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { useSession } from './session-context.tsx';

// Signed-out visitors go to sign-in; used by every screen that needs a session. A plain redirect, not the router's
// Stack.Protected: that one changes the route table in the same render as the sign-in, and the redirect after
// "Preview as" was lost (blank screen).
export function RequireSession({ children }: { children: ReactNode }) {
  const { state } = useSession();
  return state.status === 'signedIn' ? children : <Redirect href="/sign-in" />;
}
