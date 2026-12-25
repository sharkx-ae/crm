import { and, asc, desc, eq, ilike, like, or, type SQL, sql } from 'drizzle-orm';
import { email, leadStatus } from '../../contracts/common.ts';
import type { ContactRow, ContactsPage, ContactsQuery } from '../../contracts/contacts.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withTenant } from '../../lib/tenant/index.ts';
import { assertCan } from '../leads/access.ts';
import { likePattern, phoneDigits } from '../leads/filters.ts';
import { phoneDisplay } from '../leads/projection.ts';
import { leads } from '../leads/schema.ts';
import { projects } from '../projects/schema.ts';
import { waConversations } from '../whatsapp/schema.ts';
import { companyDomain } from './company.ts';
import { contacts } from './schema.ts';

// GET /contacts (F4b S8). Staff only. Counts, latest status and last activity are over non-test leads, so a
// person who only exists as a test lead is not in the list. For a B2B client one row is one company (R16, company.ts). Newest activity first. The api applies the page (`limit` rows
// from `(page - 1) * limit`); `total` is the whole filtered set.

/** Whether Contacts groups this client's people by company. */
export async function isB2b(tx: Tx, projectId: string): Promise<boolean> {
  const [project] = await tx
    .select({ businessType: projects.businessType })
    .from(projects)
    .where(eq(projects.id, projectId));
  return project?.businessType === 'b2b';
}

/** A stored address the contract would refuse must not fail the whole page. */
function safeEmail(raw: string | null): string | null {
  const parsed = raw === null ? null : email.safeParse(raw);
  return parsed?.success ? parsed.data : null;
}

function stamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Name, email, or (when there are enough digits) the phone. `%` and `_` mean themselves. */
function searchSql(q: string | undefined) {
  const text = q?.trim();
  if (!text) return undefined;
  const digits = phoneDigits(text);
  return or(
    ilike(contacts.name, likePattern(text)),
    ilike(contacts.email, likePattern(text)),
    digits ? like(contacts.phoneE164, `%${digits}%`) : undefined,
  );
}

export async function listContacts(
  session: ResolvedSession,
  q: ContactsQuery,
): Promise<ContactsPage> {
  assertCan(session, 'contact.read', q.projectId);

  return withTenant(session, async (tx) => {
    // One row per contact that has a real lead. Test leads never count.
    const stats = tx
      .select({
        contactId: leads.contactId,
        leadCount: sql<number>`count(*)::int`.as('lead_count'),
        latestStatus:
          sql<string>`(array_agg(${leads.status} order by ${leads.createdAt} desc, ${leads.id} desc))[1]`.as(
            'latest_status',
          ),
        lastLeadAt: sql<Date>`max(${leads.createdAt})`.as('last_lead_at'),
      })
      .from(leads)
      .where(and(eq(leads.projectId, q.projectId), eq(leads.isTest, false)))
      .groupBy(leads.contactId)
      .as('lead_stats');

    const chats = tx
      .select({
        contactId: waConversations.contactId,
        lastMessageAt: sql<Date | null>`max(${waConversations.lastMessageAt})`.as(
          'last_message_at',
        ),
      })
      .from(waConversations)
      .where(eq(waConversations.projectId, q.projectId))
      .groupBy(waConversations.contactId)
      .as('contact_chats');

    // greatest ignores nulls on Postgres 18; coalesce covers a null message time either way.
    const b2b = await isB2b(tx, q.projectId);
    const search = searchSql(q.q);
    const people = tx
      .select({
        id: sql<string>`${contacts.id}`.as('person_id'),
        name: sql<string | null>`${contacts.name}`.as('person_name'),
        phoneE164: sql<string | null>`${contacts.phoneE164}`.as('person_phone'),
        email: sql<string | null>`${contacts.email}`.as('person_email'),
        domain: companyDomain(b2b).as('company_domain'),
        // A company is found when any of its people match, and then shows all of them.
        found: sql<boolean>`coalesce(${b2b && search ? search : sql`true`}, false)`.as('found'),
        leadCount: sql<number>`${stats.leadCount}`.as('person_leads'),
        latestStatus: sql<string>`${stats.latestStatus}`.as('person_status'),
        lastLeadAt: sql<Date>`${stats.lastLeadAt}`.as('person_last_lead'),
        lastActivityAt:
          sql<Date>`coalesce(greatest(${stats.lastLeadAt}, ${chats.lastMessageAt}), ${stats.lastLeadAt})`.as(
            'person_activity',
          ),
      })
      .from(contacts)
      .innerJoin(stats, eq(stats.contactId, contacts.id))
      .leftJoin(chats, eq(chats.contactId, contacts.id))
      .where(and(eq(contacts.projectId, q.projectId), b2b ? undefined : search))
      .as('people');

    // One row per company, or per person when there is no company (always, for a B2C client). The person shown for a
    // company is the one active last.
    const newest = <T>(column: SQL.Aliased<T>) =>
      sql<T>`(array_agg(${column} order by ${people.lastActivityAt} desc, ${people.id} desc))[1]`;
    const count = sql<number>`count(*)::int`;
    const leadCount = sql<number>`sum(${people.leadCount})::int`;
    const latestStatus = sql<string>`(array_agg(${people.latestStatus} order by ${people.lastLeadAt} desc, ${people.id} desc))[1]`;
    const lastActivity = sql<Date>`max(${people.lastActivityAt})`;
    const id = newest(people.id);
    const company = sql`case when count(*) > 1 then ${people.domain} end`;
    const columns = {
      contact: sql`lower(coalesce(${company}, ${newest(people.name)}, ${newest(people.phoneE164)}, ''))`,
      email: sql`lower(coalesce(${company}, ${newest(people.email)}, ''))`,
      leads: leadCount,
      status: latestStatus,
      activity: lastActivity,
    };
    // The requested column and direction, then newest activity first, then id (a stable order for paging).
    const by = q.sort ? [(q.dir === 'asc' ? asc : desc)(columns[q.sort])] : [];

    const groups = [people.domain, sql`case when ${people.domain} is null then ${people.id} end`];
    const having = and(
      sql`bool_or(${people.found})`,
      q.status ? sql`${latestStatus} = ${q.status}` : undefined,
    );

    const records = await tx
      .select({
        id,
        name: newest(people.name),
        phoneE164: newest(people.phoneE164),
        email: newest(people.email),
        domain: people.domain,
        people: count,
        leadCount,
        latestStatus,
        lastActivityAt: lastActivity,
        total: sql<number>`count(*) over()::int`.mapWith(Number),
      })
      .from(people)
      .groupBy(...groups)
      .having(having)
      .orderBy(...by, desc(lastActivity), desc(id))
      .limit(q.limit)
      .offset((q.page - 1) * q.limit);

    let total = records[0]?.total ?? 0;
    if (records.length === 0 && q.page > 1) {
      const matched = tx
        .select({ one: sql<number>`1`.as('one') })
        .from(people)
        .groupBy(...groups)
        .having(having)
        .as('matched');
      const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(matched);
      total = counted?.total ?? 0;
    }

    const rows: ContactRow[] = records.map((row) => {
      const status = leadStatus.safeParse(row.latestStatus);
      if (!status.success) throw new AppError('INTERNAL');
      return {
        id: row.id,
        name: row.name,
        phone: row.phoneE164,
        phoneDisplay: phoneDisplay(row.phoneE164),
        email: safeEmail(row.email),
        leadCount: row.leadCount,
        latestStatus: status.data,
        lastActivityAt: stamp(row.lastActivityAt),
        company: row.domain && row.people > 1 ? { domain: row.domain, people: row.people } : null,
      };
    });

    return { rows, total };
  });
}
