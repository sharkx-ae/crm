// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { locale, type Role, role, sessionStage } from './common.ts';

// CONTRACTS §1. Roles do not nest. Staff (super_admin, manager) see every project; a client only its own.
// Invariant (not typed): staff projectIds = [], client projectIds = its projects, the first one joined first (R17).
export const session = z.object({
  userId: z.uuid(),
  role,
  projectIds: z.array(z.uuid()),
  locale,
  stage: sessionStage,
});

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
  // R16: a client's own users own its leads and tasks, so they assign them too (their own project only).
  'lead.assign': ALL,
  'lead.delete': STAFF,
  'chat.note': STAFF,
  // R8: reply to a customer on WhatsApp (one message, inside the 24 h window). Staff and the client's own users, for
  // their own project only (`can()` checks the project for the client role).
  'whatsapp.send': ALL,
  'task.manage': ALL,
  // R19: support tickets. Only a client user raises one, for its own project; only staff change its status.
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
} as const satisfies Record<string, readonly Role[]>;

export type Session = z.infer<typeof session>;
export type Action = keyof typeof actionRoles;

const actions = Object.keys(actionRoles) as [Action, ...Action[]];
export const action = z.enum(actions);

// A client's own tour is not inside a project. Passing another project's id still refuses.
const UNPROJECTED = new Set<Action>(['tour.manage_own']);

// Pure, so web (UX: hide, refuse early) and api (enforcement) run the same table.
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
