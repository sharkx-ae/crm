import { describe, expect, it } from 'vitest';
import { canChangeStatus, canRaise, firstTab, listScope } from './status.ts';

describe('who sees what in Support (M11)', () => {
  it('staff open on Open, a client user on All', () => {
    expect(firstTab('manager')).toBe('open');
    expect(firstTab('super_admin')).toBe('open');
    expect(firstTab('client')).toBe('all');
  });

  it('staff read every client project; a client user reads the open one, or nothing without one', () => {
    expect(listScope('manager', 'p1')).toEqual({ projectId: undefined }); // not the project chosen elsewhere
    expect(listScope('super_admin', null)).toEqual({ projectId: undefined });
    expect(listScope('client', 'p1')).toEqual({ projectId: 'p1' });
    expect(listScope('client', null)).toBeNull();
  });

  it('only staff change a status, and only a client user raises a ticket', () => {
    expect(canChangeStatus('client')).toBe(false);
    expect(canChangeStatus('manager')).toBe(true);
    expect(canRaise('client')).toBe(true);
    expect(canRaise('manager')).toBe(false);
    expect(canRaise('super_admin')).toBe(false);
  });
});
