'use server';

import { z } from 'zod';
import {
  waConnectRequest,
  waConnectResponse,
  waNumberDeleteCounts,
} from '../../contracts/whatsapp.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

// F3a / F3.1. can() runs here for the UX; the api re-checks it, talks to Meta and writes the audit row. The code and
// session info come from the browser (Embedded Signup) and are only hints: the api verifies them against the token.
export const connectWhatsApp = defineAction(
  {
    input: waConnectRequest.extend({ projectId: z.uuid() }),
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }) => {
    const { projectId, ...body } = input;
    return apiCall(waConnectResponse, `/projects/${projectId}/whatsapp/connect`, {
      method: 'POST',
      body,
      // The api makes four Graph calls in a row (10 s each at worst). Giving up sooner would show an error for a
      // connection that then completes, and the single-use code could not be retried.
      timeoutMs: 60_000,
    });
  },
);

const numberRef = z.object({ projectId: z.uuid(), numberId: z.uuid() });

// R7: what deleting a number would remove, for the confirmation. Staff only: the people go with the number.
export const previewWaNumberDelete = defineAction(
  { input: numberRef, action: (i) => ({ action: 'contact.delete', projectId: i.projectId }) },
  async ({ input }) =>
    apiCall(
      waNumberDeleteCounts,
      `/projects/${input.projectId}/whatsapp/numbers/${input.numberId}/delete-counts`,
    ),
);

// R7: delete a number with its chats, messages, photos and the contacts only reachable through it. The api re-checks
// the permission, does it in one transaction and writes the one audit row.
export const deleteWaNumber = defineAction(
  { input: numberRef, action: (i) => ({ action: 'contact.delete', projectId: i.projectId }) },
  async ({ input }) =>
    apiCall(
      waNumberDeleteCounts,
      `/projects/${input.projectId}/whatsapp/numbers/${input.numberId}`,
      // Removing thousands of people takes a while; giving up sooner would show an error for a delete that completes.
      { method: 'DELETE', timeoutMs: 60_000 },
    ),
);
