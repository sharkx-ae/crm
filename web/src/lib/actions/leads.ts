'use server';

import { z } from 'zod';
import { okResponse } from '../../contracts/auth.ts';
import {
  addNoteRequest,
  addNoteResponse,
  assignLeadRequest,
  assignLeadResponse,
  leadDetail,
  leadNotesResponse,
  markLeadRequest,
  markLeadResponse,
  saveFormMappingRequest,
  updateLeadRequest,
  updateLeadResponse,
} from '../../contracts/leads.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

// F4a S2: the connect wizard's "Check the fields" step (the wizard itself is F14b). Staff, or a client user on its
// own client (integration.manage); the api re-checks and answers 404 for a form of another client.
export const saveFormMapping = defineAction(
  {
    input: saveFormMappingRequest.extend({ formId: z.uuid() }),
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(okResponse, `/lead-forms/${input.formId}/mapping`, {
      method: 'PUT',
      body: { projectId: input.projectId, mapping: input.mapping },
    }),
);

// F4b S6: MQL, SQL or Not qualified (+ a reason from the client's list). Staff and the client's own users
// (lead.mark); the api checks the reason, writes the event, the audit row and the outbox rows.
export const markLead = defineAction(
  {
    input: markLeadRequest.extend({ leadId: z.uuid() }),
    action: (i) => ({ action: 'lead.mark', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(markLeadResponse, `/leads/${input.leadId}/status`, {
      method: 'POST',
      body: { projectId: input.projectId, to: input.to, reason: input.reason },
    }),
);

// F4b S3: the owner of a lead (staff only, lead.assign); null unassigns.
export const assignLead = defineAction(
  {
    input: assignLeadRequest.extend({ leadId: z.uuid() }),
    action: (i) => ({ action: 'lead.assign', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(assignLeadResponse, `/leads/${input.leadId}/assign`, {
      method: 'POST',
      body: { projectId: input.projectId, ownerId: input.ownerId },
    }),
);

// L7: edit a lead's contact details and campaign (staff only, lead.update). null or an empty string clears a field.
export const updateLead = defineAction(
  {
    input: updateLeadRequest.safeExtend({ leadId: z.uuid() }),
    action: (i) => ({ action: 'lead.update', projectId: i.projectId }),
  },
  async ({ input }) => {
    const { leadId, ...body } = input;
    return apiCall(updateLeadResponse, `/leads/${leadId}`, { method: 'PATCH', body });
  },
);

// L7: delete a lead for good (staff only, lead.delete). The api keeps it from coming back through a re-read source.
export const deleteLead = defineAction(
  {
    input: z.object({ projectId: z.uuid(), leadId: z.uuid() }),
    action: (i) => ({ action: 'lead.delete', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(
      okResponse,
      `/leads/${input.leadId}?${new URLSearchParams({ projectId: input.projectId })}`,
      { method: 'DELETE' },
    ),
);

// The client's "Not qualified" reasons, for the inline "Mark as" buttons of the table (a list row carries none).
export const leadReasons = defineAction(
  {
    input: z.object({ projectId: z.uuid(), leadId: z.uuid() }),
    action: (i) => ({ action: 'lead.read', projectId: i.projectId }),
  },
  async ({ input }) => {
    const detail = await apiCall(
      leadDetail,
      `/leads/${input.leadId}?${new URLSearchParams({ projectId: input.projectId })}`,
    );
    return detail.qualification.reasons;
  },
);

// F3c T14: internal notes in the lead drawer (staff only, chat.note).
export const listLeadNotes = defineAction(
  {
    input: z.object({ projectId: z.uuid(), leadId: z.uuid() }),
    action: (i) => ({ action: 'chat.note', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(
      leadNotesResponse,
      `/leads/${input.leadId}/notes?${new URLSearchParams({ projectId: input.projectId })}`,
    ),
);

export const addLeadNote = defineAction(
  {
    input: addNoteRequest.extend({ leadId: z.uuid() }),
    action: (i) => ({ action: 'chat.note', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(addNoteResponse, `/leads/${input.leadId}/notes`, {
      method: 'POST',
      body: { projectId: input.projectId, text: input.text },
    }),
);

// Delete a contact for good (staff only, contact.delete): their leads and chats go with them.
export const deleteContact = defineAction(
  {
    input: z.object({ projectId: z.uuid(), contactId: z.uuid() }),
    action: (i) => ({ action: 'contact.delete', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(
      okResponse,
      `/contacts/${input.contactId}?${new URLSearchParams({ projectId: input.projectId })}`,
      { method: 'DELETE' },
    ),
);
