// "Only the latest request may land": each request takes a ticket, and only the newest ticket's answer is used. A slow
// answer for an older choice (a range the person has already left) is dropped instead of replacing the newer numbers.
export function latestGate() {
  let last = 0;
  return {
    next: () => ++last,
    isLatest: (ticket: number) => ticket === last,
  };
}

/**
 * "Never an older answer after a newer one": unlike `latestGate`, an answer counts while nothing asked for later has been
 * used, so a newer request that fails or is still on its way does not throw it away.
 */
export function newestOnly() {
  let asked = 0;
  let used = 0;
  return {
    /** At the request; what it returns is called with the answer, and says whether to use it. */
    ask() {
      const mine = ++asked;
      return () => {
        if (mine <= used) return false;
        used = mine;
        return true;
      };
    },
    /** Nothing asked for until now counts any more. */
    dropAsked() {
      used = asked;
    },
  };
}
