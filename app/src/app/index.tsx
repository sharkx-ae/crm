import { Redirect } from 'expo-router';
import { homeFor } from '../lib/session/session-machine.ts';
import { useSession } from '../lib/session/session-context.tsx';

export default function Index() {
  const { state } = useSession();
  return <Redirect href={homeFor(state) ?? '/sign-in'} />;
}
