import type { SortDir } from '../contracts/common.ts';
import type { LeadSort, LeadTab } from '../contracts/leads.ts';
import { isUuid, LEAD_SORTS, LEAD_TABS, SOURCES } from './constants.ts';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  type PageSize,
  parsePage,
  parsePageSize,
} from './paging.ts';
import { parseSort } from './sort.ts';

// The Leads screen's state lives in the address (F4b §4.8): ?tab&q&source&owner&from&to&page&size&lead, so a reload or a shared
// link keeps the view. Pure, so the page, the toolbar and the tests share one reading and one writing of it.

export type LeadFilters = {
  tab: LeadTab;
  q: string;
  source: string;
  owner: string;
  /** A day range in the client's own calendar (2026-11-13), both ends included; '' for none. They come together. */
  from: string;
  to: string;
  /** A sortable column, or '' for the natural order (newest first). */
  sort: LeadSort | '';
  dir: SortDir;
  /** 1-based. */
  page: number;
  /** Rows per page: 10, 20, 50 or 100. Sent to the api as `limit`. */
  size: PageSize;
};

export const DEFAULT_FILTERS: LeadFilters = {
  tab: 'all',
  q: '',
  source: '',
  owner: '',
  from: '',
  to: '',
  sort: '',
  dir: 'asc',
  page: DEFAULT_PAGE,
  size: DEFAULT_PAGE_SIZE,
};

/** A client never sees the owner, so it cannot sort by it. */
const CLIENT_SORTS = LEAD_SORTS.filter((s) => s !== 'owner');

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const TAB_SET = new Set<string>(LEAD_TABS);
const SOURCE_SET = new Set<string>(SOURCES);

/** A real calendar day written 2026-11-13, or ''. */
function parseDay(v: string | undefined): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? '' : v;
}

/**
 * Reads the address. A value the contract refuses (an unknown tab, a page of 0, a size of 5000) is dropped, never an
 * error page; an old `?limit=` link is ignored; and a client never carries an owner filter.
 */
export function parseLeadFilters(raw: Raw, o: { client: boolean }): LeadFilters {
  const tabRaw = first(raw.tab);
  const sourceRaw = first(raw.source);
  const ownerRaw = first(raw.owner);
  const q = first(raw.q)?.trim().slice(0, 120);
  // A range needs both ends, in order; anything else is dropped (a half-typed link still opens the list).
  const fromRaw = parseDay(first(raw.from));
  const toRaw = parseDay(first(raw.to));
  const days =
    fromRaw && toRaw && fromRaw <= toRaw ? { from: fromRaw, to: toRaw } : { from: '', to: '' };
  return {
    tab: tabRaw && TAB_SET.has(tabRaw) ? (tabRaw as LeadTab) : DEFAULT_FILTERS.tab,
    q: q ?? '',
    source: sourceRaw && SOURCE_SET.has(sourceRaw) ? sourceRaw : '',
    owner:
      o.client || !ownerRaw ? '' : ownerRaw === 'unassigned' || isUuid(ownerRaw) ? ownerRaw : '',
    ...days,
    ...parseSort(raw.sort, raw.dir, o.client ? CLIENT_SORTS : LEAD_SORTS),
    page: parsePage(raw.page),
    size: parsePageSize(raw.size),
  };
}

/**
 * The day range after the person edits one end of it. The two ends always travel together: choosing a first date makes
 * that one day (the other end follows it), choosing the other end makes a range, an end that would cross the other
 * pulls it along, and clearing either end clears both.
 */
export function pairDays(
  current: { from: string; to: string },
  change: Partial<{ from: string; to: string }>,
): { from: string; to: string } {
  const next = { ...current, ...change };
  if (!next.from || !next.to) {
    const picked = (change.from ?? change.to) || '';
    return picked ? { from: picked, to: picked } : { from: '', to: '' };
  }
  if (next.from > next.to) {
    return 'from' in change ? { from: next.from, to: next.from } : { from: next.to, to: next.to };
  }
  return next;
}

/**
 * The query string for `current` with `change` applied, defaults left out. Changing the tab, the search, a filter or
 * the page size starts over at page 1 (unless the change names a page). `lead` (the open drawer) is carried unless
 * `change.lead` is null. `edit` (the drawer's edit form, L7) is carried with the same lead and dropped when the
 * change names another lead or none.
 */
export function leadsSearch(
  current: LeadFilters,
  change: Partial<LeadFilters> & { lead?: string | null; edit?: boolean } = {},
  lead: string | null = null,
  edit = false,
): string {
  const { lead: nextLead = lead, edit: askedEdit, ...patch } = change;
  const nextEdit = askedEdit ?? (nextLead === lead ? edit : false);
  const resets = (
    ['tab', 'q', 'source', 'owner', 'from', 'to', 'size', 'sort', 'dir'] as const
  ).some((k) => k in patch && patch[k] !== current[k]);
  const f: LeadFilters = {
    ...current,
    ...patch,
    page: 'page' in patch ? (patch.page as number) : resets ? DEFAULT_PAGE : current.page,
  };
  const p = new URLSearchParams();
  if (f.tab !== DEFAULT_FILTERS.tab) p.set('tab', f.tab);
  if (f.q) p.set('q', f.q);
  if (f.source) p.set('source', f.source);
  if (f.owner) p.set('owner', f.owner);
  if (f.from && f.to) {
    p.set('from', f.from);
    p.set('to', f.to);
  }
  if (f.sort) {
    p.set('sort', f.sort);
    p.set('dir', f.dir);
  }
  if (f.page !== DEFAULT_PAGE) p.set('page', String(f.page));
  if (f.size !== DEFAULT_PAGE_SIZE) p.set('size', String(f.size));
  if (nextLead) {
    p.set('lead', nextLead);
    if (nextEdit) p.set('edit', '1');
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The api (and export) query for these filters; the export sends no paging: it is the whole filtered set. */
export function leadsApiParams(
  projectId: string,
  f: LeadFilters,
  o: { withPaging: boolean },
): URLSearchParams {
  const p = new URLSearchParams({ projectId, tab: f.tab });
  if (f.q) p.set('q', f.q);
  if (f.source) p.set('source', f.source);
  if (f.owner) p.set('owner', f.owner);
  if (f.from && f.to) {
    p.set('from', f.from);
    p.set('to', f.to);
  }
  if (f.sort) {
    p.set('sort', f.sort);
    p.set('dir', f.dir);
  }
  if (o.withPaging) {
    p.set('page', String(f.page));
    p.set('limit', String(f.size));
  }
  return p;
}
