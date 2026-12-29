import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';

/**
 * Calls `fn` every `ms` while this screen is the one in front AND the app is in the foreground (never in the background:
 * a phone must not keep asking for nothing). It asks once at once when the app comes back to the front.
 */
export function usePoll(fn: () => void, ms: number, enabled = true) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      let timer: ReturnType<typeof setInterval> | null = null;
      const stop = () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
      const start = () => {
        stop();
        timer = setInterval(() => fnRef.current(), ms);
      };
      if (AppState.currentState === 'active') start();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          fnRef.current();
          start();
        } else stop();
      });
      return () => {
        stop();
        sub.remove();
      };
    }, [ms, enabled]),
  );
}
