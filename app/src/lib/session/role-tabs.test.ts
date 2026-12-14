import { describe, expect, it } from 'vitest';
import { isStaff, tabsFor } from './role-tabs.ts';

describe('tabsFor', () => {
  it('a client sees Overview, Leads and Inbox, never Tasks', () => {
    expect(tabsFor('client')).toEqual(['overview', 'leads', 'inbox']);
  });

  it('both staff roles see the four tabs, four at most (M0d)', () => {
    expect(tabsFor('manager')).toEqual(['overview', 'leads', 'inbox', 'tasks']);
    expect(tabsFor('super_admin')).toEqual(tabsFor('manager'));
    expect(tabsFor('super_admin')).toHaveLength(4);
  });

  it('isStaff follows the roles of CONTRACTS §1', () => {
    expect(isStaff('client')).toBe(false);
    expect(isStaff('manager')).toBe(true);
    expect(isStaff('super_admin')).toBe(true);
  });
});
