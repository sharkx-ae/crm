import { expect, it, vi } from 'vitest';
import { leadCount } from './stage-chips.tsx';

vi.mock('react-native', () => ({
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: unknown) => s },
  View: 'View',
}));
vi.mock('../../theme/theme.ts', () => ({ colors: {}, radius: {}, space: [], MIN_TARGET: 48 }));
vi.mock('../ui/text.tsx', () => ({ Text: 'Text' }));

it('R-P9: a large number is written as on the web', () => {
  expect(leadCount(1)).toBe('1 lead');
  expect(leadCount(1000)).toBe('1,000 leads');
});
