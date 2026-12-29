import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MENU } from './menu.ts';

// Workspace and Setup screens show the client project they are about under their title (M13 S1): with several projects it
// is the only place that says whose form, file or sign-in this is. The sheets over them have no title bar.
const SCREENS = [
  'contacts',
  'contact/[id]',
  'pipeline',
  'reports',
  'integrations/index',
  'integrations/[platform]',
  'website-form',
  'import-leads',
  'setup-sign-in',
  'setup-choose',
  'setup-webhook',
  'setup-fields',
  'settings/index',
  'settings/client-users',
  'settings/qualification',
  'settings/conversion',
  'settings/client-type',
  'settings/hours',
  'settings/stages',
  'user-invite',
  'support/index',
];

describe('the name of the client project under the title', () => {
  it.each(SCREENS)('%s', (file) => {
    const src = readFileSync(`src/app/${file}.tsx`, 'utf8');
    expect(src).toContain('<ProjectTitle');
    // No plain title beside it, apart from the invite of a manager, who belongs to no client project.
    const plain = src.match(/<Stack\.Screen\s+options=\{\{\s*title:/g) ?? [];
    expect(plain).toHaveLength(file === 'user-invite' ? 1 : 0);
  });

  it('every Menu row about one client project is on the list', () => {
    for (const { path } of MENU.filter((r) => r.perProject))
      expect(
        SCREENS.some((s) => `/${s}` === path || `/${s}` === `${path}/index`),
        path,
      ).toBe(true);
  });
});
