import { afterEach, vi } from 'vitest';
import type { Me } from '../../contracts/auth.ts';
import { draw, type El } from './hooks.ts';

// Draws a real screen in a test, on a stand-in for the phone: React Native's own parts are plain names, the api and the
// router are given by the test. For tests only. Call `fakePhone()` first and load the screen, and every store, after it:
//   const phone = fakePhone();
//   const { default: Screen } = await import('../../app/lead-mark.tsx');
//   const screen = phone.show(Screen);

export const PROJECT = '00000000-0000-4000-8000-0000000000a1';
export const OTHER_PROJECT = '00000000-0000-4000-8000-0000000000a2';
const option = (id: string, name: string) => ({
  id,
  name,
  timezone: 'Asia/Dubai',
  role: 'manager',
});

export const person = (role: Me['role'] = 'manager'): Me => ({
  userId: '00000000-0000-4000-8000-000000000001',
  name: 'Person',
  email: 'person@example.com',
  role,
  projectIds: role === 'client' ? [PROJECT] : [],
  locale: 'en',
  stage: 'active',
});

/** A list draws its header, its rows and its footer. */
const noStatusBar = () => null;
const drawList = (p: Record<string, unknown>) => {
  const rows = (p.data ?? []) as unknown[];
  const row = p.renderItem as (o: { item: unknown; index: number }) => unknown;
  return [
    p.ListHeaderComponent,
    rows.length > 0 ? rows.map((item, index) => row({ item, index })) : p.ListEmptyComponent,
    p.ListFooterComponent,
  ];
};

type Alerted = [title: string, message?: string];

export function fakePhone() {
  const shown: { unmount: () => void }[] = [];
  afterEach(() => {
    for (const tree of shown.splice(0)) tree.unmount();
    vi.clearAllMocks();
  });
  let guarded = false;
  const it = {
    /** Whether leaving the screen asks first, as last drawn. */
    guarded: () => guarded,
    me: person() as Me,
    session: null as unknown,
    api: {} as Record<string, unknown>,
    /** What else the session gives: signIn, signOut ... */
    calls: {} as Record<string, unknown>,
    params: {} as Record<string, string>,
    offline: false,
    /** Whether the drawn screen is the one in front. */
    focused: true,
    /** The window; swap the two for a phone on its side. */
    size: { width: 390, height: 844 },
    /** How large the person has set the phone's text. */
    fontScale: 1,
    project: {
      status: 'ready',
      options: [option(PROJECT, 'Palm Fitness'), option(OTHER_PROJECT, 'Marina Dental')],
      project: option(PROJECT, 'Palm Fitness'),
      canChoose: true,
      select: vi.fn(),
      open: vi.fn(async () => true),
      reload: vi.fn(),
    } as Record<string, unknown>,
    router: {
      back: vi.fn(),
      push: vi.fn(),
      replace: vi.fn(),
      dismissTo: vi.fn(),
      navigate: vi.fn(),
      canGoBack: () => true,
    },
    toast: vi.fn<(text: string, kind?: string) => void>(),
    alert: vi.fn<(...a: Alerted) => void>(),
    announce: vi.fn<(text: string) => void>(),
    share: vi.fn(async () => undefined),
    /** The system sign-in window (M16 S2). Closed by the person unless a test says otherwise. */
    browser: vi.fn(
      async (_url: string, _returnTo: string): Promise<{ type: string; url?: string }> => ({
        type: 'cancel',
      }),
    ),
    /** Draws a route. */
    show: (Screen: unknown, props: object = {}) => {
      const tree = draw(() => ({ type: Screen, props }));
      shown.push(tree);
      const named = (label: string | RegExp) => (e: El) => {
        const own = e.props.accessibilityLabel ?? e.props.label ?? e.props.title;
        return (
          typeof own === 'string' && (label instanceof RegExp ? label.test(own) : own === label)
        );
      };
      const handler = (label: string | RegExp) => {
        const hit = tree
          .all()
          .filter((e) => typeof e.props.onPress === 'function' && named(label)(e))
          .at(-1); // the innermost: what the finger touches
        if (!hit) throw new Error(`nothing to press called ${label}`);
        if (hit.props.disabled) throw new Error(`${label} is disabled`);
        return hit.props.onPress as (e?: unknown) => unknown;
      };
      const press = (label: string | RegExp) => handler(label)();
      /** Two taps before the screen is drawn again. */
      const pressTwice = (label: string | RegExp) => {
        const tap = handler(label);
        tap();
        tap();
      };
      return {
        ...tree,
        press,
        pressTwice,
        text: () => tree.words().join('\n'),
        find: (type: unknown) => tree.all().filter((e) => e.type === type),
        type: (text: string, label?: string | RegExp) => {
          const box = tree
            .all()
            .filter((e) => e.type === 'TextInput' && (!label || named(label)(e)))
            .at(-1);
          if (!box) throw new Error(`no box called ${label ?? ''}`);
          (box.props.onChangeText as (t: string) => void)(text);
        },
      };
    },
  };

  vi.doMock('react', async (load) => (await import('./hooks.ts')).fakeReact(await load()));
  vi.doMock('react-native', () => {
    class Value {
      setValue() {}
      interpolate() {
        return 1;
      }
    }
    const moves = () => ({ start: (done?: () => void) => done?.(), stop() {} });
    const still = () => ({ start() {}, stop() {} }); // a loop would never end
    return {
      ActivityIndicator: 'ActivityIndicator',
      AccessibilityInfo: {
        announceForAccessibility: it.announce,
        isReduceMotionEnabled: async () => true,
        addEventListener: () => ({ remove() {} }),
      },
      Alert: { alert: it.alert },
      Animated: { View: 'View', Value, timing: moves, spring: moves, loop: still, sequence: still },
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
      Easing: { out: () => 0, in: () => 0, cubic: 0 },
      FlatList: drawList,
      I18nManager: { isRTL: false },
      Image: 'Image',
      Keyboard: { dismiss() {}, addListener: () => ({ remove() {} }) },
      Linking: { openURL: async () => undefined },
      Modal: 'Modal',
      PanResponder: { create: () => ({ panHandlers: {} }) },
      Platform: {
        OS: 'ios',
        Version: '18.0',
        select: (o: Record<string, unknown>) => o.ios ?? o.default,
      },
      Pressable: 'Pressable',
      RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView',
      Share: { share: it.share },
      StyleSheet: { create: (s: object) => s, hairlineWidth: 1, flatten: (s: unknown) => s },
      Switch: 'Switch',
      Text: 'RNText',
      TextInput: 'TextInput',
      View: 'View',
      useWindowDimensions: () => ({
        ...it.size,
        scale: 1,
        fontScale: it.fontScale,
      }),
    };
  });
  vi.doMock('react-native-svg', () => ({
    default: 'Svg',
    Circle: 'Circle',
    Defs: 'Defs',
    G: 'G',
    LinearGradient: 'LinearGradient',
    Path: 'Path',
    Rect: 'Rect',
    Stop: 'Stop',
  }));
  vi.doMock('react-native-safe-area-context', () => ({
    SafeAreaView: 'SafeAreaView',
    useSafeAreaInsets: () =>
      Object.fromEntries(['top', 'bottom', 'left', 'right'].map((side) => [side, 0])),
  }));
  vi.doMock('expo-router', async () => {
    const { useEffect } = await import('react');
    return {
      Redirect: 'Redirect',
      Stack: { Screen: 'StackScreen' },
      Tabs: { Screen: 'TabsScreen' },
      // Run again when a test brings the screen back to the front and draws it (`phone.focused`).
      useFocusEffect: (run: () => void) => useEffect(run, [run, it.focused]),
      useIsFocused: () => true,
      useLocalSearchParams: () => it.params,
      usePathname: () => '/',
      // As the router's: it returns the way to let go.
      usePreventRemove: (on: boolean) => {
        guarded = on;
        return () => undefined;
      },
      useNavigation: () => ({ dispatch() {}, isFocused: () => it.focused }),
      useRouter: () => it.router,
    };
  });
  vi.doMock('expo-web-browser', () => ({ openAuthSessionAsync: it.browser }));
  vi.doMock('expo-network', () => ({
    useNetworkState: () => ({ isConnected: !it.offline, isInternetReachable: !it.offline }),
  }));
  vi.doMock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: it.share }));
  vi.doMock('expo-constants', () => ({
    default: { expoConfig: null },
    ExecutionEnvironment: { StoreClient: 'storeClient' },
  }));
  vi.doMock('expo-notifications', () => ({}));
  vi.doMock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    getItemAsync: async () => null,
    setItemAsync: async () => undefined,
    deleteItemAsync: async () => undefined,
  }));
  vi.doMock('expo-status-bar', () => ({ StatusBar: noStatusBar }));
  vi.doMock('expo-device', () => ({ isDevice: true }));
  vi.doMock('expo-file-system', async () => (await import('./files.ts')).fakeFileSystem);
  vi.doMock('../env.ts', () => ({
    getEnv: () => ({
      apiUrl: 'https://api.example.com',
      webUrl: 'https://crm.example.com',
    }),
  }));
  vi.doMock('../../components/ui/toast.tsx', () => ({ useToast: () => it.toast }));
  vi.doMock('../session/session-context.tsx', () => ({
    useSession: () => ({
      state: it.session ?? { status: 'signedIn', me: it.me },
      api: it.api,
      ...it.calls,
    }),
    useMe: () => {
      if (it.session) throw new Error('useMe needs a signed-in session'); // as the real one
      return it.me;
    },
  }));
  vi.doMock('../session/project-context.tsx', () => ({ useProject: () => it.project }));
  return it;
}

export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
