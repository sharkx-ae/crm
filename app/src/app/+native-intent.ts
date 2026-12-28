import { Alert } from 'react-native';
import { t } from '../lib/i18n/index.ts';
import { takeReturnLink } from '../lib/integrations/sign-in-flow.ts';

// The router asks here before it turns a link into a screen. A platform sign-in coming back (M20) carries a one-time
// code: it is taken here and never routed. Every other link goes on as it is.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  return takeReturnLink(path, initial, (why) =>
    Alert.alert(
      t(why === 'expired' ? 'integrations.reason.code_expired' : 'integrations.signIn.notStarted'),
    ),
  );
}
