import { useEffect } from 'react';
import { Alert } from 'react-native';
import { type LinkWord, linkWords } from '../data/integrations-store.ts';
import { t } from '../i18n/index.ts';
import type { SessionState } from '../session/session-machine.ts';

const show = (why: LinkWord) =>
  Alert.alert(
    t(why === 'expired' ? 'integrations.reason.code_expired' : 'integrations.signIn.notStarted'),
  );

/**
 * What a sign-in link that did nothing has to say (M20 S3) is said only to someone who is signed in. A link that starts
 * the app waits for the session check; for someone signed out it is dropped, never kept for after the sign-in.
 */
export function useLinkWords(status: SessionState['status']): void {
  useEffect(() => {
    if (status === 'booting' || status === 'bootError') return linkWords.wait();
    linkWords.hear(status === 'signedIn' ? show : () => undefined);
  }, [status]);
}
