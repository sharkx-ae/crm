/**
 * Runs only the first call. For a sheet that closes itself on a tap: a second fast tap lands while it is still sliding
 * away, and would go back once more, out of the form under it. `useState(once)` gives each opening its own.
 */
export function once(): (run: () => void) => void {
  let done = false;
  return (run) => {
    if (done) return;
    done = true;
    run();
  };
}
