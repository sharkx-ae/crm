import { describe, expect, it } from 'vitest';
import { dueLabel, taskGroup } from './due.ts';

const now = new Date('2026-12-14T10:00:00Z'); // 14:00 in Dubai (UTC+4)
const Z = 'Asia/Dubai';

describe('taskGroup', () => {
  it('overdue wins, then the client project calendar decides today or later', () => {
    expect(taskGroup({ dueAt: null, overdue: false }, Z, now)).toBe('noDue');
    expect(taskGroup({ dueAt: '2026-12-13T14:00:00Z', overdue: true }, Z, now)).toBe('overdue');
    expect(taskGroup({ dueAt: '2026-12-14T13:00:00Z', overdue: false }, Z, now)).toBe('today');
    expect(taskGroup({ dueAt: '2026-12-16T05:00:00Z', overdue: false }, Z, now)).toBe('later');
  });

  it('23:30 in Dubai is still today there even though it is already tomorrow elsewhere', () => {
    // 19:30 UTC is 23:30 in Dubai on 14 Dec
    expect(taskGroup({ dueAt: '2026-12-14T19:30:00Z', overdue: false }, Z, now)).toBe('today');
    expect(
      taskGroup({ dueAt: '2026-12-14T19:30:00Z', overdue: false }, 'Pacific/Auckland', now),
    ).toBe('later');
  });
});

describe('dueLabel', () => {
  it('names today, tomorrow and yesterday, with the time in the client project zone', () => {
    expect(dueLabel('2026-12-14T13:00:00Z', Z, now)).toBe('Today 17:00');
    expect(dueLabel('2026-12-15T05:30:00Z', Z, now)).toBe('Tomorrow 09:30');
    expect(dueLabel('2026-12-13T14:00:00Z', Z, now)).toBe('Yesterday 18:00');
  });

  it('a later date shows the day and month', () => {
    expect(dueLabel('2026-12-20T06:00:00Z', Z, now)).toBe('20 Dec, 10:00');
  });

  it('an unknown zone does not throw', () => {
    expect(() => dueLabel('2026-12-20T06:00:00Z', 'Not/AZone', now)).not.toThrow();
  });
});
