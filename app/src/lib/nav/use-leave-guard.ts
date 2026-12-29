import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { t } from '../i18n/index.ts';
import { useStillOpen } from './use-still-open.ts';

/**
 * Leaving a form with unsaved changes asks first (M13 S2): the header Back, the iOS swipe and Android Back all pass here.
 * Call the returned function before leaving on purpose, after a save. (The old `beforeRemove` event no longer exists in
 * this router: a listener for it is never called.)
 */
export function useLeaveGuard(dirty: boolean) {
  const [free, setFree] = useState(false);
  const stillOpen = useStillOpen();
  const unlock = usePreventRemove(dirty && !free, ({ repeat }) =>
    Alert.alert(t('common.leave.title'), undefined, [
      { text: t('common.leave.stay'), style: 'cancel' },
      {
        text: t('common.leave.leave'),
        style: 'destructive',
        onPress: () => {
          // A save that ended behind this question has closed the form already: going back again would close the next.
          if (!stillOpen()) return;
          setFree(true);
          repeat();
        },
      },
    ]),
  );
  return () => {
    setFree(true);
    unlock();
  };
}
