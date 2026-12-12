'use client';

import { useCallback, useRef } from 'react';

/**
 * Synchronous double-submit guard. Prevents a second click/submit before React's next render
 * and always releases in `finally` so an error never locks the control.
 */
export function useSubmitGuard() {
  const busy = useRef(false);
  return useCallback(async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    try {
      return await fn();
    } finally {
      busy.current = false;
    }
  }, []);
}
