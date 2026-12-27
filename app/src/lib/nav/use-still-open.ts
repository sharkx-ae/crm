import { useCallback, useEffect, useRef } from 'react';

/**
 * Whether this screen or sheet is still there when an answer arrives. One that was swiped away while saving must not go
 * back again: that would close the screen under it.
 */
export function useStillOpen(): () => boolean {
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  return useCallback(() => open.current, []);
}
