import { Redirect } from 'expo-router';
import { useSession } from '../lib/session/session-context.tsx';
import { homeFor } from '../lib/session/session-machine.ts';

export default function Index() {
  const { state } = useSession();
  return <Redirect href={homeFor(state) ?? '/sign-in'} />;
}
