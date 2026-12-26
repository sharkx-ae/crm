'use server';

import { z } from 'zod';
import {
  createTicketRequest,
  setTicketStatusRequest,
  ticketDetail,
} from '../../contracts/tickets.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

export const createTicket = defineAction(
  {
    input: createTicketRequest,
    action: (i) => ({ action: 'ticket.create', projectId: i.projectId }),
  },
  async ({ input }) => apiCall(ticketDetail, '/tickets', { method: 'POST', body: input }),
);

export const setTicketStatus = defineAction(
  {
    input: setTicketStatusRequest.extend({ id: z.uuid() }),
    action: (i) => ({ action: 'ticket.manage', projectId: i.projectId }),
  },
  async ({ input: { id, ...body } }) =>
    apiCall(ticketDetail, `/tickets/${id}/status`, { method: 'POST', body }),
);
