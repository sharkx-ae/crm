// Server-only read for the audit log (F1e). The browser never calls the api.
import { type AuditPage, auditPage } from '../../contracts/audit.ts';
import { apiCall } from '../api/client.ts';
import { type AuditFilters, auditApiParams } from '../audit-url.ts';

/** One page of the audit log. `timeZone` turns the calendar days into inclusive instants. */
export async function getAudit(filters: AuditFilters, timeZone: string): Promise<AuditPage> {
  return apiCall(auditPage, `/audit?${auditApiParams(filters, timeZone)}`);
}
