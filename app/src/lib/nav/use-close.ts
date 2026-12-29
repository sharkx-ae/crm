import { type Href, useNavigation, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';

/** Longer than two fast taps, shorter than answering "Leave without saving your changes?" and tapping again. */
const TAPS_MS = 500;

/**
 * The way out for every button, row or area that the person taps to close (Cancel, Close, Done, outside a dialog). Going
 * back happens a moment after the tap, so a second fast tap would go back once more and close the screen underneath.
 * Here it does nothing: for a moment after the first tap, and once this screen is no longer in front. When the screen is
 * still there afterwards (the person chose Stay) it closes again as usual. Android Back and the swipe do not pass here.
 * `otherwise`: where to go when there is nothing to go back to (opened by a link).
 */
export function useClose(otherwise?: Href): () => void {
  const router = useRouter();
  const navigation = useNavigation();
  const closing = useRef(false);
  return useCallback(() => {
    if (closing.current || !navigation.isFocused()) return;
    closing.current = true;
    setTimeout(() => {
      closing.current = false;
    }, TAPS_MS);
    if (otherwise && !router.canGoBack()) router.replace(otherwise);
    else router.back();
  }, [router, navigation, otherwise]);
}
