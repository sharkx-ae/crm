// Server-only read for the audit log (F1e). The browser never calls the api.
import { auditPage } from '../../contracts/audit.ts';
import { apiCall } from '../api/client.ts';
import { type AuditTable, toAuditTable } from '../audit-present.ts';
import { type AuditFilters, auditApiParams } from '../audit-url.ts';

/** One page of the audit log. `timeZone` turns the calendar days into inclusive instants. */
export async function getAudit(filters: AuditFilters, timeZone: string): Promise<AuditTable> {
  // Strip `meta` here. The screen is a client component, so a full api row would be sent to the browser.
  const page = await apiCall(auditPage, `/audit?${auditApiParams(filters, timeZone)}`);
  return toAuditTable(page);
}
