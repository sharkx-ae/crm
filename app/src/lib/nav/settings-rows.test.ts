import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Role } from '../../contracts/common.ts';
import { t } from '../i18n/index.ts';
import { GUARDED, MENU, mayOpen } from './menu.ts';
import { SETTINGS } from './settings-rows.ts';

const P1 = '00000000-0000-4000-8000-000000000001';
const person = (role: Role, projectIds: string[] = []) => ({
  role,
  projectIds,
  stage: 'active' as const,
});
const client = person('client', [P1]);
const manager = person('manager');
const superAdmin = person('super_admin');
const file = (path: string) =>
  [`src/app${path}.tsx`, `src/app${path}/index.tsx`].find((f) => existsSync(f));
const built = (path: string) => {
  const f = file(path);
  return f !== undefined && !readFileSync(f, 'utf8').includes('NotFoundScreen as default');
};

describe('who may open Settings, Team and Audit log (M17, M19)', () => {
  it('Settings screens: staff yes, a client user no, also on its own project', () => {
    for (const { path } of GUARDED.filter((g) => g.path.startsWith('/settings'))) {
      expect(mayOpen(manager, path, P1), path).toBe(true);
      expect(mayOpen(superAdmin, path, P1), path).toBe(true);
      expect(mayOpen(client, path, P1), path).toBe(false);
      expect(mayOpen(client, path, null), path).toBe(false);
    }
  });

  it('Team and Audit log: the super admin only', () => {
    for (const path of ['/team', '/audit']) {
      expect(mayOpen(superAdmin, path, null), path).toBe(true);
      expect(mayOpen(manager, path, P1), path).toBe(false);
      expect(mayOpen(client, path, P1), path).toBe(false);
    }
  });
});

describe('the second line of a Settings row', () => {
  it('Conversion feedback says what it is about, as drawn in the mockup', () => {
    const hint = SETTINGS.find((r) => r.key === 'conversion')?.hint;
    expect(hint && t(hint)).toBe('What is sent to Meta and Google');
  });
});

describe('no row leads to a screen that is not built', () => {
  it('in the Menu and in Settings', () => {
    for (const { path } of [...MENU, ...SETTINGS]) expect(built(path), path).toBe(true);
  });

  it('every Settings row has a rule, and no row twice', () => {
    const rules = new Set(GUARDED.map((g) => g.path));
    for (const { path } of SETTINGS) expect(rules.has(path), path).toBe(true);
    expect(new Set(SETTINGS.map((r) => r.key)).size).toBe(SETTINGS.length);
  });
});
