// One `clientRequestId` per opened form, kept while sending is tried again, so a weak connection never makes two tickets
// (the api returns the first ticket for a repeated id). A new id is made after a send worked, and also when the person
// changes the project, the subject or the message after a failed send: the api would answer the repeated id with the
// first ticket and the corrected text would never be stored.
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
  let failedWith: string | null = null; // what the last failed attempt carried
  return {
    async send(projectId: string, subject: string, message: string): Promise<T> {
      const content = JSON.stringify([projectId, subject, message]);
      if (failedWith !== null && failedWith !== content) id = newId(); // an edit after a failure is a new ticket
      failedWith = content;
      const result = await send({ projectId, clientRequestId: id, subject, message });
      id = newId();
      failedWith = null;
      return result;
    },
    /** For tests and the screen: the id the next attempt will carry. */
    currentId: () => id,
  };
}
