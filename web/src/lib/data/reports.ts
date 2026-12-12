// Server-only data functions for the Overview (F13a): the api answers with the staff or the client shape.
import {
  type OverviewResponse,
  overviewResponse,
  type ReportsBreakdown,
  reportsBreakdown,
} from '../../contracts/reports.ts';
import { apiCall } from '../api/client.ts';

/** One client's Overview. Never cached: tenant data is read fresh on every request. */
export async function getOverview(projectId: string): Promise<OverviewResponse> {
  return apiCall(overviewResponse, `/reports/overview?${new URLSearchParams({ projectId })}`);
}

/** Source and campaign quality for one range. Never cached. */
export async function getBreakdown(
  projectId: string,
  range: 7 | 15 | 30 | 90,
  filter: {
    from?: string;
    to?: string;
    source?: string;
    status?: string;
    campaign?: string;
  } = {},
): Promise<ReportsBreakdown> {
  const query = new URLSearchParams({ projectId, range: String(range) });
  for (const [key, value] of Object.entries(filter)) if (value) query.set(key, value);
  return apiCall(reportsBreakdown, `/reports/breakdown?${query}`);
}
