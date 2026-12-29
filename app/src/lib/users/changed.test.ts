import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leadStore } from '../data/lead-store.ts';
import { usersChanged } from '../data/signal.ts';
import { taskStore } from '../data/task-store.ts';
import { afterUserChange } from './changed.ts';

afterEach(() => vi.restoreAllMocks());
const code = (file: string) => readFileSync(file, 'utf8');

describe('the lists that ask again after a change to a person', () => {
  it('a removed person leaves leads and tasks unassigned: those lists ask again too', () => {
    const bump = vi.spyOn(usersChanged, 'bump');
    const [leads, tasks] = [leadStore.version(), taskStore.version()];
    afterUserChange('delete');
    expect(bump).toHaveBeenCalledTimes(1);
    expect(leadStore.version()).toBeGreaterThan(leads);
    expect(taskStore.version()).toBeGreaterThan(tasks);
  });
  it('any other change reloads the people only', () => {
    const bump = vi.spyOn(usersChanged, 'bump');
    const [leads, tasks] = [leadStore.version(), taskStore.version()];
    for (const kind of ['resend', 'status', 'reset'] as const) afterUserChange(kind);
    expect(bump).toHaveBeenCalledTimes(3);
    expect([leadStore.version(), taskStore.version()]).toEqual([leads, tasks]);
  });
  it('both sheets use it', () => {
    for (const file of ['src/app/user-actions.tsx', 'src/app/user-confirm.tsx'])
      expect(code(file), file).toMatch(/changed: \(\) => afterUserChange\(/);
  });
});

describe('a card read aloud', () => {
  it('says the status once: it is in the label, so the line under it is hidden', () => {
    expect(code('src/components/users/user-card.tsx')).toMatch(
      /importantForAccessibility="no-hide-descendants">\s*<UserStatus/,
    );
  });
});

describe('the person held for the sheets', () => {
  it('is dropped when the list is back in view, so a link cannot open the last person again', () => {
    expect(code('src/components/users/user-list.tsx')).toMatch(
      /useFocusEffect\(\s*useCallback\(\(\) => userStore\.clear\(\), \[\]\)/,
    );
  });
});
