import { type Href, useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';

/**
 * Leaving on purpose once an answer has arrived (a save, a delete). Another screen may be on top by then (a tapped link
 * or notification): going back would close that one, so this screen leaves when it is in front again. A button that the
 * person taps uses `useClose` instead. `otherwise`: where to go when there is nothing to go back to (opened by a link).
 */
export function useLeaveInFront(otherwise: Href): () => void {
  const router = useRouter();
  const navigation = useNavigation();
  const waiting = useRef(false);
  const go = useCallback(() => {
    waiting.current = false;
    if (router.canGoBack()) router.back();
    else router.replace(otherwise);
  }, [router, otherwise]);
  useFocusEffect(
    useCallback(() => {
      if (waiting.current && navigation.isFocused()) go();
    }, [navigation, go]),
  );
  return useCallback(() => {
    if (navigation.isFocused()) go();
    else waiting.current = true;
  }, [navigation, go]);
}
