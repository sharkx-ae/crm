import type { LeadStatus, Role, Source } from '../contracts/common.ts';
import type { ContactSort } from '../contracts/contacts.ts';
import type { LeadSort, LeadTab, MappingTarget } from '../contracts/leads.ts';
import type { Action, Session } from '../contracts/session.ts';
import type { TicketStatus } from '../contracts/tickets.ts';

// Zod-free mirror of shared constants, enum tuples and pure helpers for client components and URL parsers.
// Kept in sync with `src/contracts/*` by `constants.test.ts` so client bundles never pull `zod` in.

export const LOCALE_IN_URL = false;

export const PAGE_SIZES = [10, 20, 50, 100] as const;

export const SOURCES = [
  'meta',
  'google',
  'youtube',
  'tiktok',
  'linkedin',
  'snapchat',
  'website',
  'whatsapp',
  'csv',
] as const satisfies readonly Source[];

export const LEAD_STATUSES = [
  'new',
  'mql',
  'sql',
  'not_qualified',
] as const satisfies readonly LeadStatus[];

export const TICKET_STATUSES = [
  'open',
  'in_progress',
  'resolved',
] as const satisfies readonly TicketStatus[];
export const TICKET_SUBJECT_MIN = 3;
export const TICKET_SUBJECT_MAX = 120;
export const TICKET_MESSAGE_MAX = 4000;

export const LEAD_TABS = [
  'all',
  'unreviewed',
  'mql',
  'sql',
  'not_qualified',
] as const satisfies readonly LeadTab[];

export const LEAD_SORTS = [
  'lead',
  'source',
  'campaign',
  'status',
  'owner',
  'received',
] as const satisfies readonly LeadSort[];

export const CONTACT_SORTS = [
  'contact',
  'email',
  'leads',
  'status',
  'activity',
] as const satisfies readonly ContactSort[];

export const INBOX_TABS = ['unread', 'all', 'recent', 'starred'] as const;

export const PROJECT_CITIES = ['Dubai', 'Abu Dhabi', 'Morocco'] as const;
// The first one is a new client's default (R16).
export const BUSINESS_TYPES = ['b2c', 'b2b'] as const;

export const MAPPING_TARGETS = [
  'name',
  'phone',
  'email',
  'custom',
  'notes',
  'ignore',
] as const satisfies readonly MappingTarget[];

export const WA_SIGNUP_EVENTS = ['FINISH', 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'] as const;

export const FIRST_REPLY_MINUTES_MIN = 1;
export const FIRST_REPLY_MINUTES_MAX = 240;
export const RULE_HOURS_MIN = 1;
export const RULE_HOURS_MAX = 168;

export const QUALIFICATION_REASONS_MAX = 20;
export const QUALIFICATION_REASON_MAX_LENGTH = 60;
export const QUALIFICATION_DEFINITION_MAX_LENGTH = 500;

export const KNOWN_AUDIT_ACTIONS = [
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
  'wa_number.deleted',
  'wa_chat.deleted',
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
  'ticket.created',
  'ticket.status_changed',
] as const;

const ALL = ['super_admin', 'manager', 'client'] as const;
const STAFF = ['super_admin', 'manager'] as const;
const SUPER = ['super_admin'] as const;
const CLIENT = ['client'] as const;

export const actionRoles = {
  'project.read': ALL,
  'lead.read': ALL,
  'lead.mark': ALL,
  'lead.export': ALL,
  'chat.read': ALL,
  'report.read': ALL,
  'integration.manage': ALL,
  'contact.read': STAFF,
  'contact.delete': STAFF,
  'lead.update': STAFF,
  'lead.assign': ALL,
  'lead.delete': STAFF,
  'chat.note': STAFF,
  'whatsapp.send': ALL,
  'task.manage': ALL,
  'ticket.read': ALL,
  'ticket.create': CLIENT,
  'ticket.manage': STAFF,
  'pipeline.manage': STAFF,
  'automation.manage': STAFF,
  'conversion.manage': STAFF,
  'qualification.manage': STAFF,
  'project.update': STAFF,
  'clientuser.manage': STAFF,
  'agency.read': STAFF,
  'project.create': SUPER,
  'project.delete': SUPER,
  'user.manage': SUPER,
  'audit.read': SUPER,
  // Own tour progress is not a project. `tour.reset` is the super admin clearing someone else's row.
  'tour.manage_own': ALL,
  'tour.reset': SUPER,
} as const satisfies Record<Action, readonly Role[]>;

// A client's own tour is not inside a project. Passing another project's id still refuses.
const UNPROJECTED = new Set<Action>(['tour.manage_own']);

export function can(
  s: Pick<Session, 'role' | 'projectIds' | 'stage'>,
  a: Action,
  projectId?: string,
): boolean {
  if (s.stage === 'pending_2fa') return false;
  if (!(actionRoles[a] as readonly Role[]).includes(s.role)) return false;
  if (s.role === 'client') {
    if (UNPROJECTED.has(a)) return projectId === undefined || s.projectIds.includes(projectId);
    return projectId !== undefined && s.projectIds.includes(projectId);
  }
  return true;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

const AUDIT_ACTION_RE = /^[a-z_]+\.[a-z_]+$/;
export const isAuditAction = (v: unknown): v is string =>
  typeof v === 'string' && AUDIT_ACTION_RE.test(v);

const META_EVENT_RE = /^[A-Za-z0-9 _.:-]+$/;
export const isMetaEventName = (v: string): boolean => {
  const trimmed = v.trim();
  return trimmed.length >= 1 && trimmed.length <= 50 && META_EVENT_RE.test(trimmed);
};

const GOOGLE_ACTION_ID_RE = /^\d{1,20}$/;
export const isGoogleConversionActionId = (v: string): boolean => GOOGLE_ACTION_ID_RE.test(v);

const META_ID_RE = /^\d{5,32}$/;
export const isMetaId = (v: unknown): v is string => typeof v === 'string' && META_ID_RE.test(v);
