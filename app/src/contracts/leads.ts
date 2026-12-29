// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import {
  actorKind,
  e164,
  email,
  iso,
  leadStatus,
  pageNumber,
  pageSize,
  sortDir,
  source,
} from './common.ts';
import { assigneeChoice, localDue, task } from './tasks.ts';

// F4a/F4b shapes (web plan §3.4, §4.1, §4.4). Responses carry a `view` so a client-role
// shape is always the strict allowlist and a new endpoint cannot forget the projection.
export const leadTab = z.enum(['all', 'unreviewed', 'mql', 'sql', 'not_qualified']);
export const leadSort = z.enum(['lead', 'source', 'campaign', 'status', 'owner', 'received']);
const owner = z.union([z.uuid(), z.literal('unassigned')]);

// A day in the client's own calendar, written 2026-11-13. `from` and `to` come as a pair (a single day is from = to).
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d));
const dayRange = { from: day.optional(), to: day.optional() };
const dayPair = (q: { from?: string; to?: string }) =>
  (q.from === undefined) === (q.to === undefined);
const dayOrder = (q: { from?: string; to?: string }) => !q.from || !q.to || q.from <= q.to;

// The query of a read by id (GET /leads/:id, GET /contacts/:id): can() runs on the client before the row is read.
export const projectScope = z.object({ projectId: z.uuid() });

// GET /leads. `page` (1-based) and `limit` (the page size: 10, 20, 50 or 100) page the list; `total` on the response
// is the size of the tab's whole set, whatever the page.
export const leadsQuery = z
  .object({
    projectId: z.uuid(),
    tab: leadTab.default('all'),
    q: z.string().trim().max(120).optional(),
    source: source.optional(),
    owner: owner.optional(),
    ...dayRange,
    sort: leadSort.optional(),
    dir: sortDir.optional(),
    page: pageNumber,
    limit: pageSize,
  })
  .refine(dayPair, { path: ['to'] })
  .refine(dayOrder, { path: ['to'] });

// The client allowlist (CONTRACTS §1: never stage, notes, events, isTest). Since R16 a client user sees the owner.
const leadShape = {
  id: z.uuid(),
  name: z.string().nullable(),
  phone: e164.nullable(),
  phoneDisplay: z.string().nullable(),
  email: email.nullable(),
  source,
  campaign: z.string().nullable(),
  status: leadStatus,
  reason: z.string().nullable(),
  createdAt: iso,
  answers: z.record(z.string(), z.string()),
};
const clientLeadShape = {
  ...leadShape,
  ownerId: z.uuid().nullable(),
  ownerName: z.string().nullable(),
};
/** The Overview's waiting list: the client row without the owner. */
export const waitingLeadRow = z.object(leadShape).strict();
export const clientLeadRow = z.object(clientLeadShape).strict();
export const clientLeadKeys = Object.keys(clientLeadShape) as (keyof typeof clientLeadShape)[];
/** Staff also see what R18 added: services, product and the appointment (UTC), empty until someone fills them in. The
 * defaults keep a new web working for the minute an older api still answers. */
export const staffLeadRow = z.object({
  ...clientLeadShape,
  services: z.string().nullable().default(null),
  product: z.string().nullable().default(null),
  appointmentAt: iso.nullable().default(null),
});

const counts = z.object({
  all: z.number().int().nonnegative(),
  unreviewed: z.number().int().nonnegative(),
  mql: z.number().int().nonnegative(),
  sql: z.number().int().nonnegative(),
  not_qualified: z.number().int().nonnegative(),
});
const pageBase = { counts, total: z.number().int().nonnegative(), sources: z.array(source) };
// The owner filter: the client's active users, plus anyone else who still owns a lead of this client (R16).
const ownerChoice = z.object({ id: z.uuid(), name: z.string(), active: z.boolean() });
export const leadsPage = z.discriminatedUnion('view', [
  z.object({
    view: z.literal('staff'),
    ...pageBase,
    rows: z.array(staffLeadRow),
    owners: z.array(ownerChoice),
  }),
  z.object({
    view: z.literal('client'),
    ...pageBase,
    rows: z.array(clientLeadRow),
    owners: z.array(ownerChoice),
  }),
]);

const qualification = z.object({
  mqlDefinition: z.string(),
  sqlDefinition: z.string(),
  reasons: z.array(z.string()),
});
// Both views carry the owner choices and the tasks (R16). Only staff get the WhatsApp state and the timeline.
const leadWork = {
  owners: z.array(assigneeChoice),
  // F8b: this lead's open and done tasks, and who a task can be assigned to.
  tasks: z.array(task),
  assignees: z.array(assigneeChoice),
};
export const leadDetail = z.discriminatedUnion('view', [
  z.object({
    view: z.literal('staff'),
    lead: staffLeadRow,
    qualification,
    whatsappState: z.enum(['none', 'replied', 'unreplied']),
    ...leadWork,
    timeline: z.array(
      z.object({
        id: z.uuid(),
        kind: z.string(),
        data: z.record(z.string(), z.unknown()),
        actorKind,
        actorName: z.string().nullable(),
        at: iso,
      }),
    ),
  }),
  z.object({ view: z.literal('client'), lead: clientLeadRow, qualification, ...leadWork }),
]);

// POST /leads/:id/status. Not qualified needs a reason from qualification_settings (checked by the service).
export const markLeadRequest = z.object({
  projectId: z.uuid(),
  to: z.enum(['mql', 'sql', 'not_qualified']),
  reason: z.string().trim().min(1).max(200).optional(),
});
const outboxQueued = z.number().int().nonnegative();
export const markLeadResponse = z.discriminatedUnion('view', [
  z.object({ view: z.literal('staff'), lead: staffLeadRow, outboxQueued }),
  z.object({ view: z.literal('client'), lead: clientLeadRow, outboxQueued }),
]);

// POST /leads/:id/assign (lead.assign). null = unassign; the owner must be an active user of this client (R16).
export const assignLeadRequest = z.object({ projectId: z.uuid(), ownerId: z.uuid().nullable() });
export const assignLeadResponse = z.object({ lead: clientLeadRow });

// PATCH /leads/:id (staff only, L7). name, phone and email are the CONTACT's (they change on every lead of that
// person); the rest is the lead's. null or an empty string clears a field. At least one field.
// `appointment` is a wall-clock time in the CLIENT's time zone, like a task's `due`; null clears it (R18).
const editable = (max: number) => z.string().trim().max(max).nullable().optional();
const appointment = localDue.refine((v) => {
  const at = new Date(`${v}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(v);
});
export const updateLeadRequest = z
  .object({
    projectId: z.uuid(),
    name: editable(120),
    phone: editable(40),
    email: editable(254),
    campaign: editable(200),
    services: editable(500),
    product: editable(200),
    appointment: appointment.nullable().optional(),
  })
  .refine(
    ({ projectId: _projectId, ...fields }) => Object.values(fields).some((v) => v !== undefined),
    {
      path: ['name'],
    },
  );
// `changed` is false when every value already matched what was stored (nothing was written but an audit row).
export const updateLeadResponse = z.object({ lead: staffLeadRow, changed: z.boolean() });

// DELETE /leads/:id?projectId (staff only, L7). A hard delete; the response is the shared { ok: true }.
export const deleteLeadRequest = projectScope;

// Per-form field mapping (the connect wizard's "Check the fields" step).
export const mappingTarget = z.enum(['name', 'phone', 'email', 'custom', 'notes', 'ignore']);
export const saveFormMappingRequest = z.object({
  projectId: z.uuid(),
  mapping: z.record(z.string(), mappingTarget),
});

export const leadExportCursor = z.object({
  createdAt: iso,
  id: z.uuid(),
});

// POST /leads/export: same filters as the list, optional keyset chunking. Test leads never appear.
export const leadExportRequest = z
  .object({
    projectId: z.uuid(),
    tab: leadTab.default('all'),
    q: z.string().trim().max(120).optional(),
    source: source.optional(),
    owner: owner.optional(),
    ...dayRange,
    cursor: leadExportCursor.optional(),
    limit: z.number().int().min(1).max(2_000).optional(),
  })
  .refine(dayPair, { path: ['to'] })
  .refine(dayOrder, { path: ['to'] });
const exportRowShape = {
  name: z.string().nullable(),
  phone: e164.nullable(),
  email: email.nullable(),
  source,
  campaign: z.string().nullable(),
  status: leadStatus,
  reason: z.string().nullable(),
  receivedAt: iso,
  ownerName: z.string().nullable(),
};
export const leadExportRows = z.discriminatedUnion('view', [
  z.object({
    view: z.literal('staff'),
    rows: z.array(z.object(exportRowShape)).max(10_000),
    nextCursor: leadExportCursor.nullable().optional(),
  }),
  z.object({
    view: z.literal('client'),
    rows: z.array(z.object(exportRowShape).strict()).max(10_000),
    nextCursor: leadExportCursor.nullable().optional(),
  }),
]);

// F3c T14: internal notes in the lead drawer (staff only). Additive; leadDetail is unchanged.
export const leadNote = z.object({
  id: z.uuid(),
  authorName: z.string().nullable(),
  text: z.string(),
  createdAt: iso,
});
export const leadNotesResponse = z.object({ notes: z.array(leadNote) });
export const addNoteRequest = z.object({
  projectId: z.uuid(),
  text: z.string().trim().min(1).max(4000),
});
export const addNoteResponse = z.object({ note: leadNote });

export type LeadTab = z.infer<typeof leadTab>;
export type ProjectScope = z.infer<typeof projectScope>;
export type LeadsQuery = z.infer<typeof leadsQuery>;
export type WaitingLeadRow = z.infer<typeof waitingLeadRow>;
export type ClientLeadRow = z.infer<typeof clientLeadRow>;
export type StaffLeadRow = z.infer<typeof staffLeadRow>;
export type LeadsPage = z.infer<typeof leadsPage>;
export type LeadDetail = z.infer<typeof leadDetail>;
export type MarkLeadRequest = z.infer<typeof markLeadRequest>;
export type MarkLeadResponse = z.infer<typeof markLeadResponse>;
export type AssignLeadRequest = z.infer<typeof assignLeadRequest>;
export type UpdateLeadRequest = z.infer<typeof updateLeadRequest>;
export type UpdateLeadResponse = z.infer<typeof updateLeadResponse>;
export type MappingTarget = z.infer<typeof mappingTarget>;
export type SaveFormMappingRequest = z.infer<typeof saveFormMappingRequest>;
export type LeadExportRequest = z.infer<typeof leadExportRequest>;
export type LeadExportRows = z.infer<typeof leadExportRows>;
export type LeadSort = z.infer<typeof leadSort>;
export type LeadNote = z.infer<typeof leadNote>;
export type LeadNotesResponse = z.infer<typeof leadNotesResponse>;
export type AddNoteRequest = z.infer<typeof addNoteRequest>;
export type AddNoteResponse = z.infer<typeof addNoteResponse>;
