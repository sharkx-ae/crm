import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Has a screen reader say `text` when it appears or changes (M23-43). A message that shows up in place is not read out by
 * itself on an iPhone; on Android the live region of the same view does it, and this adds nothing harmful.
 */
export function useAnnounce(text: string | null | undefined): void {
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
