import { and, desc, eq } from 'drizzle-orm';
import type { AddNoteRequest, AddNoteResponse, LeadNotesResponse } from '../../contracts/leads.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { users } from '../auth/schema.ts';
import { assertCan } from './access.ts';
import { leads, notes } from './schema.ts';

/**
 * Strip C0 controls (and DEL) except tab and newline. Keeps printable text and Unicode
 * (including bidi marks); XSS payloads stay as text and are escaped on render.
 */
export function sanitizeNoteText(raw: string): string {
  // Strip C0 controls and DEL; keep tab (9) and newline (10).
  let out = '';
  for (const ch of raw) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 9 || c === 10 || (c > 31 && c !== 127)) out += ch;
  }
  return out;
}

async function chargeNote(userId: string): Promise<void> {
  try {
    const result = await withSystem(null, (tx) =>
      hit(tx, rateKey('lead-note', userId), rules.leadNote),
    );
    if (!result.allowed)
      throw new AppError('RATE_LIMITED', { retryAfterSec: result.retryAfterSec });
  } catch (e) {
    if (e instanceof AppError) throw e;
    await reportError({ source: 'api', fingerprint: 'leads:note-limiter', message: 'limiter' });
  }
}

/** GET /leads/:id/notes — staff only (`chat.note`). Newest first. */
export async function listLeadNotes(
  session: ResolvedSession,
  leadId: string,
  projectId: string,
): Promise<LeadNotesResponse> {
  assertCan(session, 'chat.note', projectId);
  return withTenant(session, async (tx) => {
    const [lead] = await tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), eq(leads.projectId, projectId), eq(leads.isTest, false)));
    if (!lead) throw new AppError('NOT_FOUND');

    const rows = await tx
      .select({
        id: notes.id,
        authorName: users.name,
        text: notes.text,
        createdAt: notes.createdAt,
      })
      .from(notes)
      .leftJoin(users, eq(users.id, notes.authorId))
      .where(and(eq(notes.leadId, leadId), eq(notes.projectId, projectId)))
      .orderBy(desc(notes.createdAt), desc(notes.id))
      .limit(500);

    return {
      notes: rows.map((row) => ({
        id: row.id,
        authorName: row.authorName,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  });
}

/**
 * POST /leads/:id/notes — staff only. Audit meta is `{ noteId }` only (never the text).
 */
export async function addLeadNote(
  session: ResolvedSession,
  leadId: string,
  body: AddNoteRequest,
): Promise<AddNoteResponse> {
  const { projectId } = body;
  assertCan(session, 'chat.note', projectId);
  await chargeNote(session.userId);

  const text = sanitizeNoteText(body.text).trim();
  if (!text) {
    throw new AppError('VALIDATION', {
      details: { issues: [{ path: 'text', code: 'too_small' }] },
    });
  }
  if (text.length > 4000) {
    throw new AppError('VALIDATION', {
      details: { issues: [{ path: 'text', code: 'too_big' }] },
    });
  }

  return withTenant(session, async (tx) => {
    const [lead] = await tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), eq(leads.projectId, projectId), eq(leads.isTest, false)));
    if (!lead) throw new AppError('NOT_FOUND');

    const [row] = await tx
      .insert(notes)
      .values({
        projectId,
        leadId,
        authorId: session.userId,
        text,
      })
      .returning({
        id: notes.id,
        text: notes.text,
        createdAt: notes.createdAt,
      });
    if (!row) throw new AppError('INTERNAL');

    await audit(tx, {
      actor: actorOf(session),
      projectId,
      action: 'lead.note_added',
      entity: 'lead',
      entityId: leadId,
      meta: { noteId: row.id },
    });

    return {
      note: {
        id: row.id,
        authorName: session.name,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
      },
    };
  });
}
