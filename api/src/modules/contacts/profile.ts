import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { email, leadStatus } from '../../contracts/common.ts';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withTenant } from '../../lib/tenant/index.ts';
import { users } from '../auth/schema.ts';
import { assertCan } from '../leads/access.ts';
import {
  leadContactJoin,
  leadOwnerJoin,
  leadRowColumns,
  phoneDisplay,
  toStaffLead,
} from '../leads/projection.ts';
import { leadEvents, leads, notes } from '../leads/schema.ts';
import { waConversations, waMessages, waNumbers } from '../whatsapp/schema.ts';
import { companyDomain } from './company.ts';
import { isB2b } from './list.ts';
import { contacts } from './schema.ts';

// GET /contacts/:id (F4b S9). Staff only. Leads are the contact's non-test leads, newest first. A contact that
// only has test leads is not found, the same as the list hiding it. For a B2B client the profile is the company's (R16):
// the leads, chats, notes and marks of everyone who shares the contact's email domain, with the people listed.

function safeEmail(raw: string | null): string | null {
  const parsed = raw === null ? null : email.safeParse(raw);
  return parsed?.success ? parsed.data : null;
}

export async function getContactProfile(
  session: ResolvedSession,
  id: string,
  projectId: string,
): Promise<ContactProfile> {
  assertCan(session, 'contact.read', projectId);

  return withTenant(session, async (tx) => {
    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.id, id), eq(contacts.projectId, projectId)));
    if (!contact) throw new AppError('NOT_FOUND');

    const people = await companyPeople(tx, projectId, id);
    const ids = people ? people.rows.map((p) => p.id) : [id];

    const records = await tx
      .select({ ...leadRowColumns, contactId: leads.contactId })
      .from(leads)
      .innerJoin(contacts, leadContactJoin)
      .leftJoin(users, leadOwnerJoin)
      .where(
        and(inArray(leads.contactId, ids), eq(leads.projectId, projectId), eq(leads.isTest, false)),
      )
      .orderBy(desc(leads.createdAt), desc(leads.id))
      .limit(200);
    if (records.length === 0) throw new AppError('NOT_FOUND');

    const shown = records.map((r) => ({ ...toStaffLead(r), contactId: r.contactId }));
    return {
      contact: {
        id: contact.id,
        name: contact.name,
        phone: contact.phoneE164,
        phoneDisplay: phoneDisplay(contact.phoneE164),
        email: safeEmail(contact.email),
        createdAt: contact.createdAt.toISOString(),
      },
      company: people
        ? {
            domain: people.domain,
            people: people.rows.map((p) => ({
              id: p.id,
              name: p.name,
              phoneDisplay: phoneDisplay(p.phoneE164),
              email: safeEmail(p.email),
              leadCount: p.leadCount,
            })),
          }
        : null,
      leads: shown,
      chats: await chatsOf(tx, projectId, ids),
      notes: await notesOf(tx, projectId, ids),
      statusChanges: await marksOf(tx, projectId, ids),
    };
  });
}

/** Everyone of this contact's company who has a real lead, newest first; null when it has no company or is alone in it. */
async function companyPeople(tx: Tx, projectId: string, contactId: string) {
  if (!(await isB2b(tx, projectId))) return null;
  const domain = companyDomain(true);
  const [own] = await tx.select({ domain }).from(contacts).where(eq(contacts.id, contactId));
  if (!own?.domain) return null;
  const rows = await tx
    .select({
      id: contacts.id,
      name: contacts.name,
      phoneE164: contacts.phoneE164,
      email: contacts.email,
      leadCount: sql<number>`count(${leads.id})::int`,
    })
    .from(contacts)
    .innerJoin(leads, and(eq(leads.contactId, contacts.id), eq(leads.isTest, false)))
    .where(and(eq(contacts.projectId, projectId), sql`${domain} = ${own.domain}`))
    .groupBy(contacts.id)
    .orderBy(desc(sql`max(${leads.createdAt})`), desc(contacts.id))
    .limit(500);
  return rows.length > 1 && rows.some((r) => r.id === contactId)
    ? { domain: own.domain, rows }
    : null;
}

/** One row per WhatsApp number these people have written on, with how many messages that chat holds. */
async function chatsOf(tx: Tx, projectId: string, contactIds: string[]) {
  const rows = await tx
    .select({
      numberLabel: waNumbers.label,
      phoneE164: waNumbers.phoneE164,
      messages: sql<number>`count(${waMessages.id})::int`,
    })
    .from(waConversations)
    .innerJoin(waNumbers, eq(waNumbers.id, waConversations.numberId))
    .leftJoin(waMessages, eq(waMessages.conversationId, waConversations.id))
    .where(
      and(inArray(waConversations.contactId, contactIds), eq(waConversations.projectId, projectId)),
    )
    .groupBy(waNumbers.id, waNumbers.label, waNumbers.phoneE164)
    .orderBy(asc(waNumbers.label), asc(waNumbers.id))
    .limit(100);
  return rows.map((row) => ({
    numberLabel: row.numberLabel,
    phoneDisplay: phoneDisplay(row.phoneE164),
    messages: row.messages,
  }));
}

async function notesOf(tx: Tx, projectId: string, contactIds: string[]) {
  const rows = await tx
    .select({
      id: notes.id,
      leadId: notes.leadId,
      authorName: users.name,
      text: notes.text,
      createdAt: notes.createdAt,
    })
    .from(notes)
    .innerJoin(leads, eq(leads.id, notes.leadId))
    .leftJoin(users, eq(users.id, notes.authorId))
    .where(
      and(
        inArray(leads.contactId, contactIds),
        eq(leads.projectId, projectId),
        eq(leads.isTest, false),
      ),
    )
    .orderBy(desc(notes.createdAt), desc(notes.id))
    .limit(500);
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/** Marks from lead_events. `byName` is the actor; a reason is only stored for Not qualified. */
async function marksOf(tx: Tx, projectId: string, contactIds: string[]) {
  const rows = await tx
    .select({
      leadId: leadEvents.leadId,
      data: leadEvents.data,
      byName: users.name,
      at: leadEvents.at,
    })
    .from(leadEvents)
    .innerJoin(leads, eq(leads.id, leadEvents.leadId))
    .leftJoin(users, eq(users.id, leadEvents.actorId))
    .where(
      and(
        eq(leadEvents.kind, 'status_changed'),
        inArray(leads.contactId, contactIds),
        eq(leads.projectId, projectId),
        eq(leads.isTest, false),
      ),
    )
    .orderBy(desc(leadEvents.at), desc(leadEvents.id))
    .limit(500);

  const out: ContactProfile['statusChanges'] = [];
  for (const row of rows) {
    const from = leadStatus.safeParse(row.data.from);
    const to = leadStatus.safeParse(row.data.to);
    if (!from.success || !to.success) continue;
    out.push({
      leadId: row.leadId,
      from: from.data,
      to: to.data,
      reason: typeof row.data.reason === 'string' ? row.data.reason : null,
      byName: row.byName,
      at: row.at.toISOString(),
    });
  }
  return out;
}
