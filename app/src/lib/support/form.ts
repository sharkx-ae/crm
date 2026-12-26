import {
  TICKET_MESSAGE_MAX,
  TICKET_SUBJECT_MAX,
  TICKET_SUBJECT_MIN,
} from '../../contracts/tickets.ts';

// The new-ticket form (M11 S2). The limits are the contract's, so the phone and the api agree. The api cleans the text
// again and checks the length a second time; the phone only makes it hard to send something that will be refused.
export type FormProblems = {
  subject: 'short' | 'long' | null;
  message: 'empty' | 'long' | null;
};

export function ticketProblems(subject: string, message: string): FormProblems {
  const s = subject.trim().length;
  const m = message.trim().length;
  return {
    subject: s < TICKET_SUBJECT_MIN ? 'short' : s > TICKET_SUBJECT_MAX ? 'long' : null,
    message: m === 0 ? 'empty' : m > TICKET_MESSAGE_MAX ? 'long' : null,
  };
}

export const canSendTicket = (subject: string, message: string): boolean => {
  const p = ticketProblems(subject, message);
  return p.subject === null && p.message === null;
};

/** Going back with anything typed asks "Discard this ticket?" (the iOS swipe and Android Back too). */
export const hasTypedText = (subject: string, message: string): boolean =>
  subject.trim() !== '' || message.trim() !== '';

export { TICKET_MESSAGE_MAX, TICKET_SUBJECT_MAX };
