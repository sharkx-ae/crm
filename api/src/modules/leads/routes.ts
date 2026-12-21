import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { okResponse } from '../../contracts/auth.ts';
import {
  addNoteRequest,
  addNoteResponse,
  assignLeadRequest,
  assignLeadResponse,
  deleteLeadRequest,
  leadDetail,
  leadExportRequest,
  leadExportRows,
  leadNotesResponse,
  leadsPage,
  leadsQuery,
  markLeadRequest,
  markLeadResponse,
  projectScope,
  saveFormMappingRequest,
  updateLeadRequest,
  updateLeadResponse,
} from '../../contracts/leads.ts';
import { qualificationResponse, saveQualificationRequest } from '../../contracts/qualification.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { assignLead } from './assign.ts';
import { deleteLead } from './delete.ts';
import { getLead } from './detail.ts';
import { exportLeads } from './export.ts';
import { saveFormMapping } from './forms.ts';
import { listLeads } from './list.ts';
import { addLeadNote, listLeadNotes } from './notes.ts';
import { getQualification, saveQualification } from './qualification.ts';
import { markLead } from './status.ts';
import { updateLead } from './update.ts';

// F4a S2 and F4b. Every route carries projectId (the tenant rule): can() checks the client before anything is read.
// The service picks the client or staff projection from the session role; routes never choose.
export const leadRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/leads',
      access: 'session',
      query: leadsQuery,
      action: ({ query }) => ({ action: 'lead.read', projectId: query.projectId }),
      response: leadsPage,
    },
    async ({ query, session }) => listLeads(session, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/leads/:id',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      query: projectScope,
      action: ({ query }) => ({ action: 'lead.read', projectId: query.projectId }),
      response: leadDetail,
    },
    async ({ params, query, session }) => getLead(session, params.id, query.projectId),
  );

  // Status MQL / SQL / Not qualified: staff and the client's own users (lead.mark). One audit row, a no-op included.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/leads/:id/status',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: markLeadRequest,
      action: ({ body }) => ({ action: 'lead.mark', projectId: body.projectId }),
      response: markLeadResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => markLead(session, params.id, body),
  );

  // CSV export rows for the current filter (lead.export, every role). One audit row: the filter and the row count.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/leads/export',
      access: 'session',
      body: leadExportRequest,
      action: ({ body }) => ({ action: 'lead.export', projectId: body.projectId }),
      response: leadExportRows,
      audit: 'one',
    },
    async ({ body, session }) => {
      // Charge once per export initiation, not per keyset continuation chunk (a 10k export is ~10 chunks).
      if (!body.cursor) {
        const limit = await withSystem(null, (tx) =>
          hit(tx, rateKey('leads_export', session.userId), rules.leadsExport),
        );
        if (!limit.allowed) {
          throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
        }
      }
      return exportLeads(session, body);
    },
  );

  // Owner (assign or unassign): staff only (lead.assign). A no-op still writes one audit row.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/leads/:id/assign',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: assignLeadRequest,
      action: ({ body }) => ({ action: 'lead.assign', projectId: body.projectId }),
      response: assignLeadResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => assignLead(session, params.id, body),
  );

  // L7: edit a lead's contact details and campaign (lead.update, staff only). A no-op still writes one audit row.
  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/leads/:id',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: updateLeadRequest,
      action: ({ body }) => ({ action: 'lead.update', projectId: body.projectId }),
      response: updateLeadResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => updateLead(session, params.id, body),
  );

  // L7: delete a lead for good (lead.delete, staff only). One audit row; a tombstone keeps it from coming back.
  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/leads/:id',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      query: deleteLeadRequest,
      action: ({ query }) => ({ action: 'lead.delete', projectId: query.projectId }),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, query, session }) => deleteLead(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/lead-forms/:id/mapping',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: saveFormMappingRequest,
      action: ({ body }) => ({ action: 'integration.manage', projectId: body.projectId }),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => saveFormMapping(session, params.id, body),
  );

  // F3c T14: internal notes in the lead drawer (staff only; chat.note). Text never in audit.
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/leads/:id/notes',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      query: projectScope,
      action: ({ query }) => ({ action: 'chat.note', projectId: query.projectId }),
      response: leadNotesResponse,
    },
    async ({ params, query, session }) => listLeadNotes(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/leads/:id/notes',
      access: 'session',
      params: z.object({ id: z.uuid() }),
      body: addNoteRequest,
      action: ({ body }) => ({ action: 'chat.note', projectId: body.projectId }),
      response: addNoteResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => addLeadNote(session, params.id, body),
  );

  // F10b. Settings → Lead qualification, SHARKX staff only.
  const qualificationParams = z.object({ projectId: z.uuid() });

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/qualification',
      access: 'session',
      params: qualificationParams,
      action: ({ params }) => ({ action: 'qualification.manage', projectId: params.projectId }),
      response: qualificationResponse,
    },
    async ({ params, session }) => getQualification(session, params.projectId),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/projects/:projectId/qualification',
      access: 'session',
      params: qualificationParams,
      body: saveQualificationRequest,
      action: ({ params }) => ({ action: 'qualification.manage', projectId: params.projectId }),
      response: qualificationResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (params.projectId !== body.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      const { projectId, ...settings } = body;
      return saveQualification(session, projectId, settings);
    },
  );
};
