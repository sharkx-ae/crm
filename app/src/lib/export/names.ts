import { clientSlug } from './csv.ts';

// The file names of the exports: the web's (web/src/app/api/export/[kind]/route.ts), so a file from the phone and one from
// the web are named alike. `day` is the date the export was made, `from` and `to` the report's own days (YYYY-MM-DD).
export const leadsFileName = (clientName: string, day: string): string =>
  `YAN-CRM-Leads-${clientSlug(clientName)}-${day}.csv`;

export const reportFileName = (clientName: string, from: string, to: string): string =>
  `${clientSlug(clientName)}-report-${from}-${to}.csv`;
