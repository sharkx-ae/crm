// "Only the latest request may land": each request takes a ticket, and only the newest ticket's answer is used. A slow
// answer for an older choice (a range the person has already left) is dropped instead of replacing the newer numbers.
export function latestGate() {
  let last = 0;
  return {
    next: () => ++last,
    isLatest: (ticket: number) => ticket === last,
  };
}
