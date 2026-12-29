// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';

// CONTRACTS §2 enums, §1 role/locale, §7 error codes, and the id/time/phone notations.
export const source = z.enum([
  'meta',
  'google',
  'youtube',
  'tiktok',
  'linkedin',
  'snapchat',
  'website',
  'whatsapp',
  'csv',
]);
export const leadStatus = z.enum(['new', 'mql', 'sql', 'not_qualified']);
export const healthState = z.enum(['connected', 'needs_attention', 'broken', 'not_connected']);
export const mode = z.enum(['live', 'fixture', 'awaiting']);
export const direction = z.enum(['in', 'out']);
// R8: `crm` = a message staff sent from the CRM (outbound).
export const origin = z.enum(['customer', 'app', 'history', 'crm']);
export const msgType = z.enum([
  'text',
  'image',
  'audio',
  'video',
  'document',
  'sticker',
  'location',
  'other',
]);
export const actorKind = z.enum(['user', 'client', 'system']);
export const waSyncState = z.enum(['none', 'syncing', 'done', 'missed', 'declined']);
export const conversionState = z.enum(['pending', 'sent', 'retrying', 'failed', 'skipped']);
export const changeKind = z.enum(['lead', 'message', 'task', 'health', 'notification']);
// The change kinds a client-role /api/events feed may carry (CONTRACTS §2).
export const clientChangeKinds = [
  'lead',
  'message',
  'task',
  'health',
  'notification',
] as const satisfies readonly z.infer<typeof changeKind>[];
export const notificationKind = z.enum([
  'new_lead',
  'new_message',
  'no_reply',
  'task_due',
  'connection_issue',
  'client_marked',
  'rule',
  // R19: a new support ticket (staff), a changed ticket status (the client user who raised it).
  'ticket_new',
  'ticket_status',
]);
// The bells a client user reads. Since R16 a client user owns leads and tasks, so it also gets the owner's alerts.
export const clientNotificationKinds = [
  'connection_issue',
  'new_lead',
  'new_message',
  'task_due',
  'no_reply',
  'rule',
  'ticket_status',
] as const satisfies readonly z.infer<typeof notificationKind>[];
// Roles do not nest (CONTRACTS §1): what each may do lives in session.ts `actionRoles`.
export const role = z.enum(['super_admin', 'manager', 'client']);
export const locale = z.enum(['en', 'ar', 'fr']);
export const userStatus = z.enum(['invited', 'active', 'disabled']);
export const sessionStage = z.enum(['active', 'pending_2fa']);

export const iso = z.iso.datetime();
export const e164 = z.string().regex(/^\+[1-9]\d{6,14}$/);
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
// F1c S4 rules: 12+ characters, a letter and a number.
export const password = z
  .string()
  .min(12)
  .max(128)
  .regex(/[A-Za-z]/)
  .regex(/\d/);
// 32 random bytes, base64url.
export const opaqueToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const errorStatus = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VALIDATION: 422,
  RATE_LIMITED: 429,
  INTEGRATION_ERROR: 502,
  INTERNAL: 500,
  tour_unknown: 400,
} as const;

const errorCodes = Object.keys(errorStatus) as [
  keyof typeof errorStatus,
  ...(keyof typeof errorStatus)[],
];
export const errorCode = z.enum(errorCodes);
// Server-side paging (F4b, replaces "Show 20 more"): `page` is 1-based, `limit` is the page size. Shared by every
// paged list; a size outside the set is a VALIDATION error, never silently clamped.
export const PAGE_SIZES = [10, 20, 50, 100] as const;
// Capped so an absurd page is a VALIDATION error, not an offset past what Postgres accepts.
export const pageNumber = z.coerce.number().int().min(1).max(1_000_000).default(1);
export const pageSize = z.coerce
  .number()
  .pipe(z.union([z.literal(10), z.literal(20), z.literal(50), z.literal(100)]))
  .default(20);

// One error shape for every api response.
export const errorBody = z.object({
  error: z.object({
    code: errorCode,
    details: z.record(z.string(), z.unknown()).optional(),
    retryAfterSec: z.number().int().positive().optional(),
  }),
});

export type Source = z.infer<typeof source>;
export type LeadStatus = z.infer<typeof leadStatus>;
export type HealthState = z.infer<typeof healthState>;
export type Role = z.infer<typeof role>;
export type Locale = z.infer<typeof locale>;
export type ChangeKind = z.infer<typeof changeKind>;
export type ErrorCode = keyof typeof errorStatus;
export type ErrorBody = z.infer<typeof errorBody>;
export type UserStatus = z.infer<typeof userStatus>;
export type SessionStage = z.infer<typeof sessionStage>;

// Sort direction of a sortable list column (leads, contacts). The column name is per list; an absent sort keeps the
// list's natural order (newest first).
export const sortDir = z.enum(['asc', 'desc']);
export type SortDir = z.infer<typeof sortDir>;

// Single-language switch (R2). false = English only, URLs carry no locale prefix (/clients). true = the locale is back
// in the URL (/en/clients). Shared so web routes and api email links never disagree. See docs/specs/R2 §6.
export const LOCALE_IN_URL = false;
