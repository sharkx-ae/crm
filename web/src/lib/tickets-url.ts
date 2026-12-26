import type { TicketStatus } from '../contracts/tickets.ts';
import { isUuid, TICKET_STATUSES } from './constants.ts';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  type PageSize,
  parsePage,
  parsePageSize,
} from './paging.ts';

// The ticket screens' state lives in the address (R19): ?status&project&page&size&ticket. Pure, so the pages and the
// screen share one reading and one writing. `project` is the agency list's filter; `in` is the project of the open
// ticket, which that list cannot tell from its path.

export type TicketTab = TicketStatus | 'all';
export type TicketFilters = {
  tab: TicketTab;
  /** Agency list only: one client project, or '' for every one. */
  project: string;
  page: number;
  size: PageSize;
};
export type OpenTicket = { id: string; projectId: string };

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const uuidOr = (v: string | undefined) => (v && isUuid(v) ? v : '');
const TABS = new Set<string>(['all', ...TICKET_STATUSES]);

/** `home` is the tab with no `status` in the address: All for a client user, Open for staff. */
export function parseTicketsAddress(
  raw: Raw,
  home: TicketTab,
): { filters: TicketFilters; ticketId: string; ticketProject: string } {
  const status = first(raw.status);
  return {
    filters: {
      tab: status && TABS.has(status) ? (status as TicketTab) : home,
      project: uuidOr(first(raw.project)),
      page: parsePage(raw.page),
      size: parsePageSize(raw.size),
    },
    ticketId: uuidOr(first(raw.ticket)),
    ticketProject: uuidOr(first(raw.in)),
  };
}

/** The query string for `current` with `change` applied, defaults left out. Anything but a page starts at page 1. */
export function ticketsSearch(
  current: TicketFilters,
  home: TicketTab,
  change: Partial<TicketFilters> = {},
  open: { id: string; projectId?: string } | null = null,
): string {
  const resets = (['tab', 'project', 'size'] as const).some(
    (k) => k in change && change[k] !== current[k],
  );
  const f = { ...current, ...change };
  if (resets && !('page' in change)) f.page = DEFAULT_PAGE;
  const p = new URLSearchParams();
  if (f.tab !== home) p.set('status', f.tab);
  if (f.project) p.set('project', f.project);
  if (f.page !== DEFAULT_PAGE) p.set('page', String(f.page));
  if (f.size !== DEFAULT_PAGE_SIZE) p.set('size', String(f.size));
  if (open) {
    p.set('ticket', open.id);
    if (open.projectId) p.set('in', open.projectId);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The api query. The browser never filters or slices. */
export function ticketsApiParams(projectId: string, f: TicketFilters): URLSearchParams {
  const p = new URLSearchParams({ page: String(f.page), limit: String(f.size) });
  if (projectId) p.set('projectId', projectId);
  if (f.tab !== 'all') p.set('status', f.tab);
  return p;
}
