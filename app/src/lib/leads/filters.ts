import type { LeadTab } from '../../contracts/leads.ts';
import type { ReceivedPreset } from '../format/day-range.ts';

// The Leads tab's search, tab and filters, shared with the filters sheet (a separate route). In memory only.
export type LeadFilters = {
  tab: LeadTab;
  q: string;
  source: string | null;
  /** staff only: a manager id, or 'unassigned' */
  owner: string | null;
  received: ReceivedPreset;
};

export const NO_FILTERS: LeadFilters = {
  tab: 'all',
  q: '',
  source: null,
  owner: null,
  received: 'all',
};

/**
 * The filters for a tap that opens Leads from somewhere else (Overview, Reports): ONLY the one the tap is about, on top of
 * no filters. Anything the person had set on the Leads tab (a search, an owner, dates) would otherwise make the list differ
 * from the number that was tapped (M23-23).
 */
export const onlyFilter = (patch: Partial<LeadFilters>): LeadFilters => ({
  ...NO_FILTERS,
  ...patch,
});
