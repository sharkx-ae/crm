import { and, desc, lt, or, sql } from 'drizzle-orm';
import type { LeadExportRequest, LeadExportRows } from '../../contracts/leads.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { users } from '../auth/schema.ts';
import { contacts } from '../contacts/schema.ts';
import { assertCan, withProject } from './access.ts';
import { leadFilterSql, tabSql } from './filters.ts';
import {
  leadContactJoin,
  leadExportColumns,
  leadOwnerJoin,
  projectLeadExport,
} from './projection.ts';
import { leads } from './schema.ts';

// POST /leads/export (F4b S4): the list's filter and tab, newest first, with optional keyset chunking (F15g-17).
// The same `leadFilterSql` as the list, so the export is the filtered list's rows; test leads never appear;
// notes and `answers` JSONB are never exported; a client user gets its own client only (projectLeadExport).

export const EXPORT_MAX_ROWS = 10_000;

/**
 * Postgres microsecond timestamptz as an ISO-8601 UTC string with a Z (preserves the µs that `Date.toISOString()` drops).
 * Not `to_jsonb(...)`: that prints the session's offset ("+00:00"), which the contract's `iso` does not accept, so a page with
 * a next page failed its own response check.
 */
const createdAtIso = sql<string>`to_char(${leads.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export async function exportLeads(
  session: ResolvedSession,
  body: LeadExportRequest,
): Promise<LeadExportRows> {
  assertCan(session, 'lead.export', body.projectId);
  const filter = leadFilterSql(body);
  const baseWhere = and(filter, tabSql(body.tab));

  return withProject(session, body.projectId, async (tx) => {
    if (body.limit !== undefined) {
      // Compare against the exact cursor string cast back to timestamptz (microsecond-safe).
      const cursorWhere = body.cursor
        ? or(
            sql`${leads.createdAt} < ${body.cursor.createdAt}::timestamptz`,
            and(
              sql`${leads.createdAt} = ${body.cursor.createdAt}::timestamptz`,
              lt(leads.id, body.cursor.id),
            ),
          )
        : undefined;

      // Chunked keyset mode: before streaming, verify that what is still to come does not exceed EXPORT_MAX_ROWS. Every
      // chunk asks, not only the first: on the phone route the caller picks the cursor, and a made-up one must not skip
      // the cap (M22-04). An honest export passes each time, because what is left only gets smaller.
      const overflow = await tx
        .select({ id: leads.id })
        .from(leads)
        .innerJoin(contacts, leadContactJoin)
        .where(cursorWhere ? and(baseWhere, cursorWhere) : baseWhere)
        .orderBy(desc(leads.createdAt), desc(leads.id))
        .offset(EXPORT_MAX_ROWS)
        .limit(1);
      if (overflow.length > 0) {
        throw new AppError('VALIDATION', {
          details: { reason: 'too_many', max: EXPORT_MAX_ROWS },
        });
      }

      const records = await tx
        .select({ ...leadExportColumns, createdAtIso })
        .from(leads)
        .innerJoin(contacts, leadContactJoin)
        .leftJoin(users, leadOwnerJoin)
        .where(cursorWhere ? and(baseWhere, cursorWhere) : baseWhere)
        .orderBy(desc(leads.createdAt), desc(leads.id))
        .limit(body.limit + 1);

      const hasMore = records.length > body.limit;
      const page = hasMore ? records.slice(0, body.limit) : records;
      const last = page[page.length - 1];
      const nextCursor = hasMore && last ? { createdAt: last.createdAtIso, id: last.id } : null;

      const out = projectLeadExport(session, page);
      // One audit row per export initiation (first chunk only). Continuations must still write a row so
      // `audit: 'one'` on the route stays true under sharkxAssertAudit.
      await audit(tx, {
        actor: actorOf(session),
        action: 'lead.exported',
        projectId: body.projectId,
        entity: 'lead',
        meta: body.cursor
          ? { continuation: true, rows: out.rows.length }
          : {
              rows: out.rows.length,
              chunked: true,
              tab: body.tab,
              source: body.source ?? null,
              owner: body.owner ?? null,
              from: body.from ?? null,
              to: body.to ?? null,
              search: Boolean(body.q),
            },
      });
      return { ...out, nextCursor };
    }

    // Legacy unchunked mode: one more than the cap tells "exactly 10 000" from "too many" without counting twice.
    const records = await tx
      .select(leadExportColumns)
      .from(leads)
      .innerJoin(contacts, leadContactJoin)
      .leftJoin(users, leadOwnerJoin)
      .where(baseWhere)
      .orderBy(desc(leads.createdAt), desc(leads.id))
      .limit(EXPORT_MAX_ROWS + 1);
    if (records.length > EXPORT_MAX_ROWS) {
      throw new AppError('VALIDATION', { details: { reason: 'too_many', max: EXPORT_MAX_ROWS } });
    }

    const out = projectLeadExport(session, records);
    await audit(tx, {
      actor: actorOf(session),
      action: 'lead.exported',
      projectId: body.projectId,
      entity: 'lead',
      // The filter's shape and the row count: never the search text (it can be a phone number) or any row.
      meta: {
        rows: out.rows.length,
        tab: body.tab,
        source: body.source ?? null,
        owner: body.owner ?? null,
        from: body.from ?? null,
        to: body.to ?? null,
        search: Boolean(body.q),
      },
    });
    return out;
  });
}
