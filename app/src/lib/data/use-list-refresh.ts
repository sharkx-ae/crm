import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';

/** Asks again when the screen is back in view after `version` moved; otherwise the list stays where it was. */
export function useRefreshOnReturn(version: number | string, refresh: () => unknown) {
  const seen = useRef(version);
  useFocusEffect(
    useCallback(() => {
      if (seen.current === version) return;
      seen.current = version;
      void refresh();
    }, [version, refresh]),
  );
}
