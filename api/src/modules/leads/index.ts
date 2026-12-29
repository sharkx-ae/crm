// Public API of the leads module. Adapters call ingestLead, which opens its own transaction.
// Website calls ingestLeadTx so the hub's last_data_at commits with the lead, then runs afterCommit.
// The CSV job calls ingestLeadTx and skips afterCommit, so a file does not write one bell row per lead.
export { assertCan, withProject } from './access.ts';
export { assignLead, assignLeadTx } from './assign.ts';
export { deleteLead } from './delete.ts';
export { getLead } from './detail.ts';
export { effectiveSourceOf, leadEffectiveSource } from './effective-source.ts';
export { exportLeads } from './export.ts';
export { likePattern, phoneDigits } from './filters.ts';
export { saveFormMapping } from './forms.ts';
export { type IngestOutcome, ingestLead, ingestLeadTx } from './ingest.ts';
export { listLeads } from './list.ts';
export { applyMapping } from './mapping.ts';
export { addLeadNote, listLeadNotes, sanitizeNoteText } from './notes.ts';
export { defaultOwner, projectOwners } from './owners.ts';
export { normalisePhone } from './phone.ts';
export {
  clientLeadKeys,
  hideTestLeads,
  type LeadRow,
  type LeadView,
  leadViewFor,
  phoneDisplay,
  projectLead,
  projectLeadExport,
  projectLeadsPage,
  toClientLead,
  toStaffLead,
  toWaitingLead,
  visibleTo,
} from './projection.ts';
export { getQualification, saveQualification } from './qualification.ts';
export { leadRoutes } from './routes.ts';
export { type By, changeStatus, markLead } from './status.ts';
export { updateLead } from './update.ts';
