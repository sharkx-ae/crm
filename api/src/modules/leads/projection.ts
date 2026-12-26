import { eq, type SQL } from 'drizzle-orm';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { email, type Role } from '../../contracts/common.ts';
import {
  type ClientLeadRow,
  clientLeadKeys,
  type LeadExportRows,
  type LeadsPage,
  type StaffLeadRow,
  type WaitingLeadRow,
} from '../../contracts/leads.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';
import { leadEffectiveSource } from './effective-source.ts';
import { leads } from './schema.ts';

// Client-safe projections for leads (F10a S3, web plan §3.4). One rule: the service picks the shape from the
// session's role through these functions; routes never choose, and nothing spreads a database row or a query result
// into a response. The client shape is the strict allowlist `clientLeadKeys` (CONTRACTS §1): never stage, notes,
// events or isTest (the owner is in it since R16), and test leads are not shown to a client at all. RLS `client_access` (F1b) is the
// second wall.

/** A lead joined to its contact and owner: what a lead query selects before projecting. */
export type LeadRow = Pick<
  typeof leads.$inferSelect,
  | 'id'
  | 'source'
  | 'campaign'
  | 'status'
  | 'reason'
  | 'answers'
  | 'createdAt'
  | 'ownerId'
  | 'stageId'
  | 'isTest'
  | 'services'
  | 'product'
  | 'appointmentAt'
> & {
  name: string | null;
  phoneE164: string | null;
  email: string | null;
  ownerName: string | null;
};

/** What a lead query selects into a `LeadRow` (F4b). Join with `leadContactJoin` and `leadOwnerJoin`. */
export const leadRowColumns = {
  id: leads.id,
  source: leadEffectiveSource(),
  campaign: leads.campaign,
  status: leads.status,
  reason: leads.reason,
  answers: leads.answers,
  createdAt: leads.createdAt,
  ownerId: leads.ownerId,
  stageId: leads.stageId,
  isTest: leads.isTest,
  services: leads.services,
  product: leads.product,
  appointmentAt: leads.appointmentAt,
  name: contacts.name,
  phoneE164: contacts.phoneE164,
  email: contacts.email,
  ownerName: users.name,
};

/** Export-only projection: omits unused `leads.answers` JSONB, `ownerId`, and `stageId`. */
export const leadExportColumns = {
  id: leads.id,
  source: leadEffectiveSource(),
  campaign: leads.campaign,
  status: leads.status,
  reason: leads.reason,
  createdAt: leads.createdAt,
  isTest: leads.isTest,
  name: contacts.name,
  phoneE164: contacts.phoneE164,
  email: contacts.email,
  ownerName: users.name,
};

export type LeadExportRecord = Pick<
  LeadRow,
  | 'id'
  | 'source'
  | 'campaign'
  | 'status'
  | 'reason'
  | 'createdAt'
  | 'isTest'
  | 'name'
  | 'phoneE164'
  | 'email'
  | 'ownerName'
>;
export const leadContactJoin = eq(contacts.id, leads.contactId);
export const leadOwnerJoin = eq(users.id, leads.ownerId);

export type LeadView = 'staff' | 'client';

/** The response shape a role gets. A client user is always 'client'; super admins and managers are 'staff'. */
export function leadViewFor(session: { role: Role }): LeadView {
  return session.role === 'client' ? 'client' : 'staff';
}

/** Whether a lead may appear at all for this view (test leads never reach a client). */
export function visibleTo(view: LeadView, row: Pick<LeadRow, 'isTest'>): boolean {
  return view === 'staff' || !row.isTest;
}

/**
 * The SQL side of `visibleTo`: put it in the `where` of every lead query that feeds a view (rows, counts, total,
 * sources, the overview's waiting count), so the numbers and the rows agree and a page is never short after LIMIT.
 * Undefined for staff (drizzle's `and()` skips it).
 */
export function hideTestLeads(view: LeadView): SQL | undefined {
  return view === 'client' ? eq(leads.isTest, false) : undefined;
}

/** "+971 50 123 4567" for a stored E.164 number; null when there is none. */
export function phoneDisplay(e164: string | null): string | null {
  if (!e164) return null;
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/** ingestLead keeps any text with an "@"; one the contract would refuse must not fail a whole page. */
function safeEmail(raw: string | null): string | null {
  return raw && email.safeParse(raw).success ? raw : null;
}

const ALLOWED = new Set<string>(clientLeadKeys);

/**
 * The runtime safety net for a client row: exactly the allowlist keys, nothing more. It checks names, not formats,
 * so a stored value the contract would word differently can never turn a client's whole page into an error.
 */
function assertClientKeys(out: ClientLeadRow): ClientLeadRow {
  const keys = Object.keys(out);
  if (keys.length !== ALLOWED.size || keys.some((k) => !ALLOWED.has(k))) {
    throw new Error('client lead projection is outside the allowlist');
  }
  return out;
}

/** The client allowlist, field by field, so a column added to LeadRow can never leak by accident. */
export function toClientLead(row: LeadRow): ClientLeadRow {
  return assertClientKeys({
    id: row.id,
    name: row.name,
    phone: row.phoneE164,
    phoneDisplay: phoneDisplay(row.phoneE164),
    email: safeEmail(row.email),
    source: row.source,
    campaign: row.campaign,
    status: row.status,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    answers: row.answers,
    ownerId: row.ownerId,
    ownerName: row.ownerName,
  });
}

/** The Overview's waiting list: a client row without the owner, whose name that query cannot read. */
export function toWaitingLead(row: LeadRow): WaitingLeadRow {
  const { ownerId: _id, ownerName: _name, ...lead } = toClientLead(row);
  return lead;
}

/** The same fields for staff, plus services, product and the appointment (R18). */
export function toStaffLead(row: LeadRow): StaffLeadRow {
  return {
    ...toClientLead(row),
    services: row.services,
    product: row.product,
    appointmentAt: row.appointmentAt?.toISOString() ?? null,
  };
}

type PageBase = Omit<LeadsPage, 'view' | 'rows' | 'owners'>;
export type OwnerChoice = { id: string; name: string; active: boolean };

/** The page numbers, field by field: an extra count a query adds (per owner, say) never reaches a response. */
function pageBase(b: PageBase): PageBase {
  const c = b.counts;
  return {
    counts: {
      all: c.all,
      unreviewed: c.unreviewed,
      mql: c.mql,
      sql: c.sql,
      not_qualified: c.not_qualified,
    },
    total: b.total,
    sources: [...b.sources],
  };
}

/**
 * A page of leads for this session. Build the query with `hideTestLeads(leadViewFor(session))` so `counts`, `total`
 * and `sources` already exclude test leads for a client; the rows are filtered here again as a second check.
 */
export function projectLeadsPage(
  session: { role: Role },
  base: PageBase,
  rows: LeadRow[],
  owners: OwnerChoice[] = [],
): LeadsPage {
  const view = leadViewFor(session);
  const shown = rows.filter((r) => visibleTo(view, r));
  const page = {
    ...pageBase(base),
    // Copied field by field like everything else.
    owners: owners.map((o) => ({ id: o.id, name: o.name, active: o.active })),
  };
  return view === 'client'
    ? { view, ...page, rows: shown.map(toClientLead) }
    : { view, ...page, rows: shown.map(toStaffLead) };
}

/** One lead for this session: `{ view, lead }`, or null when the role may not see it (a test lead for a client). */
export function projectLead(
  session: { role: Role },
  row: LeadRow,
): { view: 'client'; lead: ClientLeadRow } | { view: 'staff'; lead: StaffLeadRow } | null {
  const view = leadViewFor(session);
  if (!visibleTo(view, row)) return null;
  return view === 'client' ? { view, lead: toClientLead(row) } : { view, lead: toStaffLead(row) };
}

/** Export rows (F10b): the same columns as the screen; test leads never appear. */
export function projectLeadExport(
  session: { role: Role },
  rows: LeadExportRecord[],
): LeadExportRows {
  const view = leadViewFor(session);
  const real = rows.filter((r) => !r.isTest);
  const cells = (r: LeadExportRecord) => ({
    name: r.name,
    phone: r.phoneE164,
    email: r.email,
    source: r.source,
    campaign: r.campaign,
    status: r.status,
    reason: r.reason,
    receivedAt: r.createdAt.toISOString(),
    ownerName: r.ownerName,
  });
  return { view, rows: real.map(cells) };
}

export { clientLeadKeys };
