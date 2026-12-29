// A tap on a notification can start the app: the client project list is then still loading. The tap waits for the list
// (ready or failed) and is then handled, instead of being sent to Overview for a project that is only not loaded yet.
export function createSettled<T>(isSettled: (value: T) => boolean) {
  let latest: T | undefined;
  let has = false;
  let waiters: ((value: T) => void)[] = [];
  return {
    /** The newest value; waiting taps are released once it is settled. */
    set(value: T) {
      latest = value;
      has = true;
      if (!isSettled(value)) return;
      const release = waiters;
      waiters = [];
      for (const w of release) w(value);
    },
    /** The settled value now, or when it settles. */
    wait(): Promise<T> {
      if (has && isSettled(latest as T)) return Promise.resolve(latest as T);
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}
