import { useCallback, useEffect, useState } from 'react';

/** Seconds left from `from` down to 0, one tick a second; `restart()` begins again. For the resend-code timer. */
export function useCountdown(from: number) {
  const [left, setLeft] = useState(from);
  const [run, setRun] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `run` restarts the timer on purpose
  useEffect(() => {
    setLeft(from);
    const id = setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [from, run]);
  const restart = useCallback(() => setRun((n) => n + 1), []);
  return { left, restart };
}

/** 0:42 */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
