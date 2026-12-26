import type { TicketStatus } from '../../contracts/tickets.ts';

export const TICKET_STATUSES: readonly TicketStatus[] = ['open', 'in_progress', 'resolved'];
export type TicketTab = 'all' | TicketStatus;
export const TICKET_TABS: readonly TicketTab[] = ['all', 'open', 'in_progress', 'resolved'];

/** Staff open on Open (what needs handling); a client opens on All (their own history). */
export const firstTab = (role: 'client' | 'manager' | 'super_admin'): TicketTab =>
  role === 'client' ? 'all' : 'open';

/** The list a person sees: staff read every client project (the project chosen elsewhere does not apply), a client
 * user reads the one open in the app. */
export const listScope = (
  role: 'client' | 'manager' | 'super_admin',
  selectedProjectId: string | null,
): { projectId: string | undefined } | null =>
  role === 'client'
    ? selectedProjectId
      ? { projectId: selectedProjectId }
      : null
    : { projectId: undefined };

/** Only staff change a status (the api answers 403 to anyone else too). */
export const canChangeStatus = (role: 'client' | 'manager' | 'super_admin'): boolean =>
  role !== 'client';

/** Only a client user raises a ticket. */
export const canRaise = (role: 'client' | 'manager' | 'super_admin'): boolean => role === 'client';
