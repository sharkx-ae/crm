// The message on screen must not outlive the session it was about (M23-15): at sign-out, or when a session ends by
// itself, the toast host is emptied, so nothing of a client project (its name can be in a message) shows over the
// sign-in page. The host registers its own way to close; sign-out only calls `clear`.
let closer: (() => void) | null = null;

export const toastBus = {
  /** The host says how to empty itself. Returns the way to let go. */
  register(close: () => void): () => void {
    closer = close;
    return () => {
      if (closer === close) closer = null;
    };
  },
  /** Closes whatever is on screen, and cancels its timer. */
  clear(): void {
    closer?.();
  },
};
