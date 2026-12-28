import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { homeFor } from './session-machine.ts';
import { useSession } from './session-context.tsx';

// Screens that need a session. Anyone else goes where their state belongs (sign-in, or the code step). A plain
// redirect, not the router's Stack.Protected: that one changes the route table in the same render as the sign-in,
// and the redirect after sign-in was lost (a blank screen, found on the first phone test).
export function RequireSession({ children }: { children: ReactNode }) {
  const { state } = useSession();
  if (state.status === 'signedIn') return children;
  return <Redirect href={homeFor(state) ?? '/sign-in'} />;
}
