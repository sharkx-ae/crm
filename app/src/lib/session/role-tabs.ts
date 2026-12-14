import type { Role } from '../../contracts/common.ts';

// The bottom tabs per role (M1 spec D3). Roles do not nest (CONTRACTS §1): a client never sees Tasks.
export type TabId = 'overview' | 'leads' | 'inbox' | 'tasks';

export const TAB_ORDER: readonly TabId[] = ['overview', 'leads', 'inbox', 'tasks'];

export function tabsFor(role: Role): TabId[] {
  return role === 'client' ? ['overview', 'leads', 'inbox'] : [...TAB_ORDER];
}

export const isStaff = (role: Role) => role !== 'client';
