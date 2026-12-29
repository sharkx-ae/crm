import { describe, expect, it, vi } from 'vitest';
import { fakePhone } from '../lib/testing/phone.ts';

// M24 S1: a change of theme shows at once on what is on screen, is kept, and loses nothing that was typed.
const phone = fakePhone();
const { createElement, useState } = await import('react');
const { TextField } = await import('../components/ui/text-field.tsx');
const { Text } = await import('../components/ui/text.tsx');
const { ThemeProvider, ThemeScope, useTheme } = await import('./theme-context.tsx');
const { themes } = await import('./theme.ts');

type Theme = ReturnType<typeof useTheme>;
type Styled = { style?: unknown };
const colorOf = (p: Styled) =>
  Object.assign({}, ...[p.style].flat(Number.POSITIVE_INFINITY).filter(Boolean)).color as string;

let theme: Theme;
const save = vi.fn();
const Probe = () => {
  theme = useTheme();
  return null;
};
const Form = () => {
  const [name, setName] = useState('');
  return createElement(TextField, { label: 'Name', value: name, onChangeText: setName });
};
const App = () =>
  createElement(ThemeProvider, {
    initial: 'light',
    save,
    children: [
      createElement(Probe, { key: 'probe' }),
      createElement(Form, { key: 'form' }),
      createElement(Text, { key: 'out' }, 'outside'),
      createElement(ThemeScope, {
        key: 'scope',
        name: 'dark',
        children: createElement(Text, null, 'inside'),
      }),
    ],
  });

describe('the theme of the app', () => {
  const words = (screen: ReturnType<typeof phone.show>) =>
    Object.fromEntries(
      screen
        .find('RNText')
        .map((e) => [String(e.props.children), colorOf(e.props as Styled)] as const),
    );

  it('changes at once, is kept, and keeps what was typed', () => {
    const screen = phone.show(App);
    screen.type('Maya', 'Name');
    expect(words(screen).outside).toBe(themes.light.ink);
    theme.setTheme('dark');
    expect(save).toHaveBeenCalledWith('dark');
    expect(words(screen).outside).toBe(themes.dark.ink);
    expect(theme.name).toBe('dark');
    expect(screen.find('TextInput')[0]?.props.value).toBe('Maya');
  });

  it('a fixed part keeps its own theme and knows the chosen one', () => {
    const screen = phone.show(App);
    expect(words(screen).inside).toBe(themes.dark.ink);
    expect(words(screen).outside).toBe(themes.light.ink);
    expect(theme.name).toBe('light');
    expect(theme.chosen).toBe('light');
  });
});
