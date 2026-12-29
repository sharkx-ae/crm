// One `clientRequestId` per message, kept while sending is tried again, so a weak connection never sends a reply twice (the
// api returns the first message for a repeated id). A new id is made after a send worked, and also when the text or the file
// changes after a failed send: the api would answer the repeated id with the first message, and the customer would get the
// text that was corrected away (M23-45). Same rule as `lib/support/sender.ts` for tickets.
export function messageRequestIds(newId: () => string) {
  let id = newId();
  let failedWith: string | null = null; // what the last attempt carried, until it worked
  return {
    /** The id for this attempt: the same as the last one while the content is the same, a new one when it changed. */
    idFor(content: readonly string[]): string {
      const now = JSON.stringify(content);
      if (failedWith !== null && failedWith !== now) id = newId();
      failedWith = now;
      return id;
    },
    /** The send worked: the next message is a different one. */
    sent(): void {
      id = newId();
      failedWith = null;
    },
    /** A different message from here on (a new file was picked). */
    fresh(): void {
      id = newId();
      failedWith = null;
    },
  };
}
