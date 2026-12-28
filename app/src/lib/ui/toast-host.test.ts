import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/ui/toast.tsx';
import { type El, elements, mount } from '../testing/hooks.ts';

vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
vi.mock('react-native', () => ({
  Animated: {
    View: 'AnimatedView',
    Value: class {
      interpolate = () => 1;
    },
  },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios },
  StyleSheet: { create: (s: object) => s },
  useWindowDimensions: () => ({ width: 400 }),
  View: 'View',
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }),
}));
vi.mock('../../components/ui/icon.tsx', () => ({ Icon: 'Icon' }));
vi.mock('../../components/ui/text.tsx', () => ({ Text: 'Text' }));

const shown = (text: string, kind?: 'success' | 'error') => {
  const host = mount(() => ToastProvider({ children: null }) as unknown as El);
  (host.now().props.value as (t: string, k?: string) => void)(text, kind);
  const els = elements(host.now().props.children);
  host.unmount();
  return {
    icon: els.find((e) => e.type === 'Icon')?.props.name,
    text: els.find((e) => e.type === 'Text')?.props.children,
    dots: els.filter((e) => (e.props.style as { width?: number } | undefined)?.width === 10).length,
  };
};

describe('what the toast host draws (M23-06, M23-49)', () => {
  it('an error has the alert icon and never the check or the dot of a success', () => {
    expect(shown('Not saved', 'error')).toEqual({ icon: 'alert', text: 'Not saved', dots: 0 });
  });
  it('a success has the check and the dot', () => {
    expect(shown('Saved')).toEqual({ icon: 'check', text: 'Saved', dots: 1 });
  });
  it('nothing to say draws nothing', () => {
    expect(shown(' ', 'error')).toEqual({ icon: undefined, text: undefined, dots: 0 });
  });
});
