// Public API of the tickets module. Other modules use only what is exported here.
export { ticketRoutes } from './routes.ts';
export { createTicket, getTicket, listTickets, setTicketStatus } from './service.ts';
