import type { Role } from '../../contracts/common.ts';

// The bottom tabs per role (M1 spec D3). Roles do not nest (CONTRACTS §1). Since R16 a client's own users work on its
// tasks too (M10 S7), so every role has the four tabs.
export type TabId = 'overview' | 'leads' | 'inbox' | 'tasks';

export const TAB_ORDER: readonly TabId[] = ['overview', 'leads', 'inbox', 'tasks'];

export function tabsFor(_role: Role): TabId[] {
  return [...TAB_ORDER];
}

export const isStaff = (role: Role) => role !== 'client';
