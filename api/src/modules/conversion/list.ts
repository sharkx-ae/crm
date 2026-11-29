import { and, desc, eq, sql } from 'drizzle-orm';
import type { ConversionEventsPage, ConversionEventsQuery } from '../../contracts/conversion.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { assertCan } from '../leads/access.ts';
import { leads } from '../leads/schema.ts';
import { projects } from '../projects/schema.ts';
import { conversionEvents } from './schema.ts';

// Settings → Conversion feedback log (F11.5). Staff only (`conversion.manage`, checked here and on the route).
// A row carries the lead's display name and ids, never a phone, an email or the payload we sent.

// Keyset cursor on (created_at, id): the timestamp travels as Postgres text so microseconds survive.
const encode = (at: string, id: string): string =>
  Buffer.from(JSON.stringify({ at, id })).toString('base64url');
function decode(cursor: string): { at: string; id: string } {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (
      typeof v.at === 'string' &&
      typeof v.id === 'string' &&
      /^[0-9T:. +-]{10,40}$/.test(v.at) &&
      /^[0-9a-f-]{36}$/.test(v.id)
    ) {
      return { at: v.at, id: v.id };
    }
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION', { details: { issues: [{ path: 'cursor', code: 'invalid' }] } });
}

export async function listConversionEvents(
  session: ResolvedSession,
  projectId: string,
  query: ConversionEventsQuery,
): Promise<ConversionEventsPage> {
  assertCan(session, 'conversion.manage', projectId);
  const after = query.cursor ? decode(query.cursor) : null;
  return withTenant(session, async (tx) => {
    const [p] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!p) throw new AppError('NOT_FOUND');
    const rows = await tx
      .select({
        id: conversionEvents.id,
        leadId: conversionEvents.leadId,
        leadName: contacts.name,
        status: conversionEvents.status,
        platform: conversionEvents.platform,
        state: conversionEvents.state,
        attempts: conversionEvents.attempts,
        error: conversionEvents.lastError,
        createdAt: conversionEvents.createdAt,
        createdText: sql<string>`${conversionEvents.createdAt}::text`,
        sentAt: conversionEvents.sentAt,
      })
      .from(conversionEvents)
      .innerJoin(leads, eq(leads.id, conversionEvents.leadId))
      .innerJoin(contacts, eq(contacts.id, leads.contactId))
      .where(
        and(
          eq(conversionEvents.projectId, projectId),
          query.state ? eq(conversionEvents.state, query.state) : undefined,
          after
            ? sql`(${conversionEvents.createdAt}, ${conversionEvents.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(conversionEvents.createdAt), desc(conversionEvents.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(({ createdText: _t, createdAt, sentAt, ...r }) => ({
        ...r,
        createdAt: createdAt.toISOString(),
        sentAt: sentAt ? sentAt.toISOString() : null,
      })),
      nextCursor: rows.length > query.limit && last ? encode(last.createdText, last.id) : null,
    };
  });
}
