import { useNavigation } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { t } from '../i18n/index.ts';

// The part of the navigation object used here (the router's own types leave it out).
type LeaveEvents = {
  addListener: (
    event: 'beforeRemove',
    cb: (e: { preventDefault: () => void; data: { action: unknown } }) => void,
  ) => () => void;
  dispatch: (action: never) => void;
};

/**
 * Leaving a form with unsaved changes asks first (M13 S2): the header Back, the iOS swipe and Android Back all pass here.
 * Call the returned function before leaving on purpose, after a save.
 */
export function useLeaveGuard(dirty: boolean) {
  const navigation = useNavigation() as unknown as LeaveEvents;
  const free = useRef(false);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!dirty || free.current) return;
        e.preventDefault();
        Alert.alert(t('common.leave.title'), undefined, [
          { text: t('common.leave.stay'), style: 'cancel' },
          {
            text: t('common.leave.leave'),
            style: 'destructive',
            onPress: () => navigation.dispatch(e.data.action as never),
          },
        ]);
      }),
    [navigation, dirty],
  );
  return () => {
    free.current = true;
  };
}
