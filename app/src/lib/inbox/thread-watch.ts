// An open chat looks again by itself (M23-22), as the web's does: a message from the customer appears without leaving and
// coming back, and it is marked as read again, so it does not stay unread behind the person's back.
export const THREAD_POLL_MS = 10_000;

/** How many of the messages are the customer's (not ours). When it grows, a new message came in. */
export const incomingCount = (rows: readonly { origin: string }[]): number =>
  rows.filter((m) => m.origin !== 'crm').length;
