import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast } from './contrast.ts';
import { themes } from './theme.ts';

// The unread count on the Inbox tab (M24 S1): the theme's own colours, never the navigation library's red.
describe('the tab badge', () => {
  it('takes its colours from the roles', () => {
    expect(readFileSync('src/app/(tabs)/_layout.tsx', 'utf8')).toContain(
      'tabBarBadgeStyle: { backgroundColor: colors.accent, color: colors.onFill }',
    );
    expect(readFileSync('src/app/_layout.tsx', 'utf8')).toContain('notification: colors.accent');
  });

  it.each(['light', 'dark'] as const)(
    'can be read in %s, and stands out on the tab bar',
    (name) => {
      const theme = themes[name];
      expect(contrast(theme.onFill, theme.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.accent, theme.panel)).toBeGreaterThanOrEqual(3);
    },
  );
});
