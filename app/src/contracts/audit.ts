// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { actorKind, iso, role } from './common.ts';

// F1e interface (plan §2.4). Each module appends its own actions in an additive `contracts:` commit.
export const auditAction = z.string().regex(/^[a-z_]+\.[a-z_]+$/);

export const knownAuditActions = [
  'auth.login',
  'auth.login_failed',
  'auth.code_verified',
  'auth.logout',
  'auth.reset_requested',
  'auth.password_changed',
  'user.invited',
  'user.invite_accepted',
  'user.status_changed',
  'user.deleted',
  // R17: removed from one client project; the account stays because they are in another.
  'user.removed_from_project',
  'user.locale_changed',
  'project.created',
  'project.updated',
  'project.deleted',
  'lead.created',
  'lead.merged',
  'lead.marked_from_chat',
  'lead.status_changed',
  'lead.assigned',
  'lead.updated',
  'lead.deleted',
  'contact.deleted',
  'lead.note_added',
  'lead.exported',
  'form.mapping_saved',
  'integration.connected',
  'integration.connect_started',
  'integration.reconnected',
  'integration.choices_saved',
  'integration.disconnected',
  'form.key_rotated',
  'form.origins_saved',
  'csv.staged',
  'csv.import_started',
  'stage.created',
  'stage.renamed',
  'stage.reordered',
  'stage.deleted',
  'lead.stage_changed',
  'notification.read',
  'wa_number.sync_changed',
  'wa_number.health_changed',
  // R7: a manager deleted a WhatsApp number with its chats, photos and contacts. Ids and counts only.
  'wa_number.deleted',
  // R9: staff deleted one WhatsApp chat (its messages and photos). Ids and counts only.
  'wa_chat.deleted',
  // R8: staff queued a WhatsApp message / the send failed for good. Ids and the type only, never the text.
  'whatsapp.message_sent',
  'whatsapp.message_failed',
  'task.created',
  'task.updated',
  'task.completed',
  'qualification.saved',
  'conversion.dataset_saved',
  'conversion.retried',
  'conversion.mapping_saved',
  'automation.settings_saved',
  'automation.rule_saved',
  'integration.health_changed',
  'tour.reset',
  // R19: no meta on a new ticket, from/to on a status change. Never the subject or the message.
  'ticket.created',
  'ticket.status_changed',
] as const;

export const auditQuery = z.object({
  userId: z.uuid().optional(),
  action: auditAction.optional(),
  projectId: z.uuid().optional(),
  from: iso.optional(),
  to: iso.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const auditEntry = z.object({
  id: z.uuid(),
  at: iso,
  actorKind,
  actorId: z.uuid().nullable(),
  actorName: z.string().nullable(),
  actorRole: role.nullable(),
  projectId: z.uuid().nullable(),
  projectName: z.string().nullable(),
  action: auditAction,
  entity: z.string().nullable(),
  entityId: z.string().nullable(),
  meta: z.record(z.string(), z.unknown()),
});

// Keyset on (at desc, id desc); the cursor is opaque base64url.
export const auditPage = z.object({
  entries: z.array(auditEntry),
  nextCursor: z.string().nullable(),
});

// M19 S3: what the phone gets. The web takes `meta` out on its own server before the page is sent; the phone has no such
// step, so its route answers with a shape that has no `meta` at all.
export const phoneAuditEntry = auditEntry.omit({ meta: true });
export const phoneAuditPage = z.object({
  entries: z.array(phoneAuditEntry),
  nextCursor: z.string().nullable(),
});

export type AuditQuery = z.infer<typeof auditQuery>;
export type AuditEntry = z.infer<typeof auditEntry>;
export type AuditPage = z.infer<typeof auditPage>;
export type PhoneAuditEntry = z.infer<typeof phoneAuditEntry>;
export type PhoneAuditPage = z.infer<typeof phoneAuditPage>;
