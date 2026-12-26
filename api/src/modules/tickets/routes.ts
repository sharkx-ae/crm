import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  createTicketRequest,
  setTicketStatusRequest,
  ticketDetail,
  ticketScope,
  ticketsPage,
  ticketsQuery,
} from '../../contracts/tickets.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { createTicket, getTicket, listTickets, setTicketStatus } from './service.ts';

const idParams = z.object({ id: z.uuid() });

// R19. The two POST routes say audit 'none' because a repeat writes no row; the first call writes exactly one.
export const ticketRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/tickets',
      access: 'session',
      query: ticketsQuery,
      action: ({ query }) => ({ action: 'ticket.read', projectId: query.projectId }),
      response: ticketsPage,
    },
    async ({ query, session }) => listTickets(session, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/tickets/:id',
      access: 'session',
      params: idParams,
      query: ticketScope,
      action: ({ query }) => ({ action: 'ticket.read', projectId: query.projectId }),
      response: ticketDetail,
    },
    async ({ params, query, session }) => getTicket(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/tickets',
      access: 'session',
      body: createTicketRequest,
      action: ({ body }) => ({ action: 'ticket.create', projectId: body.projectId }),
      response: ticketDetail,
      audit: 'none',
    },
    async ({ body, session }) => createTicket(session, body),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/tickets/:id/status',
      access: 'session',
      params: idParams,
      body: setTicketStatusRequest,
      action: ({ body }) => ({ action: 'ticket.manage', projectId: body.projectId }),
      response: ticketDetail,
      audit: 'none',
    },
    async ({ params, body, session }) => setTicketStatus(session, params.id, body),
  );
};
