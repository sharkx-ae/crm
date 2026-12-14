import { Redirect } from 'expo-router';
import { useSession } from '../lib/session/session-context.tsx';

export default function Index() {
  const { state } = useSession();
  return <Redirect href={state.status === 'signedIn' ? '/overview' : '/sign-in'} />;
}
