// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso, pageNumber, pageSize } from './common.ts';

// R19: support tickets. A client user raises one from its project; staff see every project's and mark them.
export const ticketStatus = z.enum(['open', 'in_progress', 'resolved']);
export const TICKET_SUBJECT_MIN = 3;
export const TICKET_SUBJECT_MAX = 120;
export const TICKET_MESSAGE_MAX = 4000;

export const ticketSubject = z.string().trim().min(TICKET_SUBJECT_MIN).max(TICKET_SUBJECT_MAX);
export const ticketMessage = z.string().trim().min(1).max(TICKET_MESSAGE_MAX);

export const ticketRow = z.strictObject({
  id: z.uuid(),
  projectId: z.uuid(),
  projectName: z.string(),
  subject: z.string(),
  status: ticketStatus,
  /** Null when the account that raised it was deleted. */
  createdByName: z.string().nullable(),
  createdAt: iso,
  statusChangedAt: iso.nullable(),
});

// Without `projectId`: every client project (staff only; can() refuses a client user).
export const ticketsQuery = z.object({
  projectId: z.uuid().optional(),
  status: ticketStatus.optional(),
  page: pageNumber,
  limit: pageSize,
});
export const ticketsPage = z.object({
  rows: z.array(ticketRow),
  /** Of the asked status. */
  total: z.number().int().nonnegative(),
  counts: z.record(ticketStatus, z.number().int().nonnegative()),
});

export const ticketScope = z.object({ projectId: z.uuid() });

// The client view is strict: it never says which staff member changed the status.
export const ticketDetail = z.discriminatedUnion('view', [
  z.strictObject({ view: z.literal('client'), ticket: ticketRow, message: z.string() }),
  z.strictObject({
    view: z.literal('staff'),
    ticket: ticketRow,
    message: z.string(),
    statusChangedByName: z.string().nullable(),
  }),
]);

export const createTicketRequest = z.object({
  projectId: z.uuid(),
  /** Made by the form: the same id returns the ticket already created (a double click, a retry). */
  clientRequestId: z.uuid(),
  subject: ticketSubject,
  message: ticketMessage,
});
export const setTicketStatusRequest = z.object({ projectId: z.uuid(), status: ticketStatus });

export type TicketStatus = z.infer<typeof ticketStatus>;
export type TicketRow = z.infer<typeof ticketRow>;
export type TicketsQuery = z.infer<typeof ticketsQuery>;
export type TicketsPage = z.infer<typeof ticketsPage>;
export type TicketDetail = z.infer<typeof ticketDetail>;
export type CreateTicketRequest = z.infer<typeof createTicketRequest>;
export type SetTicketStatusRequest = z.infer<typeof setTicketStatusRequest>;
