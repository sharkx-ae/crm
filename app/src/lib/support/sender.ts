// One `clientRequestId` per opened form, kept while sending is tried again, so a weak connection never makes two tickets
// (the api returns the first ticket for a repeated id). A new id is made only after a send worked.
export function ticketSender<T>(
  send: (body: {
    projectId: string;
    clientRequestId: string;
    subject: string;
    message: string;
  }) => Promise<T>,
  newId: () => string,
) {
  let id = newId();
  return {
    async send(projectId: string, subject: string, message: string): Promise<T> {
      const result = await send({ projectId, clientRequestId: id, subject, message });
      id = newId();
      return result;
    },
    /** For tests and the screen: the id the next attempt will carry. */
    currentId: () => id,
  };
}
