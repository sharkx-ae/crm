// Server-only data functions for the ticket screens (R19). Nothing here is cached.
import {
  type TicketDetail,
  type TicketsPage,
  ticketDetail,
  ticketsPage,
} from '../../contracts/tickets.ts';
import { apiCall } from '../api/client.ts';
import { ApiError } from '../api/error.ts';
import { lastPage } from '../paging.ts';
import { type OpenTicket, type TicketFilters, ticketsApiParams } from '../tickets-url.ts';

/** `projectId` '' = every client project (staff only). A page past the end answers with the last one. */
export async function getTickets(
  projectId: string,
  asked: TicketFilters,
): Promise<{ data: TicketsPage; filters: TicketFilters }> {
  const get = (f: TicketFilters) =>
    apiCall(ticketsPage, `/tickets?${ticketsApiParams(projectId, f)}`);
  const data = await get(asked);
  const last = lastPage(data.total, asked.size);
  if (asked.page <= last) return { data, filters: asked };
  const filters = { ...asked, page: last };
  return { data: await get(filters), filters };
}

/** Null when it is gone or not in that project (the api answers 404 for both). */
export async function getTicket({ id, projectId }: OpenTicket): Promise<TicketDetail | null> {
  try {
    return await apiCall(ticketDetail, `/tickets/${id}?${new URLSearchParams({ projectId })}`);
  } catch (err) {
    if (err instanceof ApiError && (err.code === 'NOT_FOUND' || err.code === 'VALIDATION'))
      return null;
    throw err;
  }
}
