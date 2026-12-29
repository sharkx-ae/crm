import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../lib/i18n/index.ts';
import { DIALOG_MAX_WIDTH } from '../../lib/layout/size-class.ts';
import { toastBus } from '../../lib/ui/toast-bus.ts';
import { hasText, type ToastKind, toastLook } from '../../lib/ui/toast-kind.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Icon } from './icon.tsx';
import { Text } from './text.tsx';

// The confirmation after every change (M0d): a check, a Blue dot and one sentence, read aloud to screen readers.
// Success is never colour alone (brand: check icon + Blue dot + text). Shown for three seconds, below the tab header
// and above everything else in the app; swipe it left or right to dismiss it early (a screen reader still hears it,
// and has a Dismiss action).
const SWIPE_AWAY = 80; // pt, or a quick flick
const FLICK = 0.6; // pt per ms
const Ctx = createContext<(text: string, kind?: ToastKind) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const [toast, setToast] = useState<{ id: number; text: string; kind: ToastKind } | null>(null);
  const counter = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const show = useCallback((message: string, kind: ToastKind = 'success') => {
    if (!hasText(message)) return;
    if (timer.current) clearTimeout(timer.current);
    counter.current += 1;
    setToast({ id: counter.current, text: message, kind });
    timer.current = setTimeout(() => setToast(null), 3000);
  }, []);
  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);
  useEffect(() => toastBus.register(dismiss), [dismiss]); // sign-out empties it (M23-15)
  const value = useMemo(() => show, [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {toast ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.host,
            {
              top: insets.top + MIN_TARGET + space[4], // clear of the tab header (logo, title, account button)
              paddingStart: insets.left,
              paddingEnd: insets.right,
            },
          ]}
        >
          <ToastCard key={toast.id} text={toast.text} kind={toast.kind} onDismiss={dismiss} />
        </View>
      ) : null}
    </Ctx.Provider>
  );
}

function ToastCard({
  text,
  kind,
  onDismiss,
}: {
  text: string;
  kind: ToastKind;
  onDismiss: () => void;
}) {
  const styles = useStyles();
  const look = toastLook(kind);
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(0)).current;
  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only a mostly horizontal drag is ours; a tap goes through untouched.
        onMoveShouldSetPanResponder: (_e, g) =>
          Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_e, g) => x.setValue(g.dx),
        onPanResponderRelease: (_e, g) => {
          if (Math.abs(g.dx) > SWIPE_AWAY || Math.abs(g.vx) > FLICK) {
            const dir = g.dx < 0 ? -1 : 1;
            Animated.timing(x, {
              toValue: dir * width,
              duration: 160,
              useNativeDriver: true,
            }).start(onDismiss);
          } else {
            Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () =>
          Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [x, width, onDismiss],
  );
  const opacity = x.interpolate({
    inputRange: [-width, 0, width],
    outputRange: [0, 1, 0],
    extrapolate: 'clamp',
  });
  return (
    <Animated.View
      {...responder.panHandlers}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityActions={[{ name: 'dismiss', label: t('common.close') }]}
      onAccessibilityAction={onDismiss}
      style={[styles.toast, { opacity, transform: [{ translateX: x }] }]}
    >
      <Icon name={look.icon} size={20} />
      {look.dot ? <View style={styles.dot} /> : null}
      <Text style={styles.text}>{text}</Text>
    </Animated.View>
  );
}

export const useToast = () => useContext(Ctx);

const useStyles = themed((colors) =>
  StyleSheet.create({
    // M9: centred and no wider than a dialog, so on a tablet it is a toast, not a banner across the screen.
    host: {
      position: 'absolute',
      start: space[4],
      end: space[4],
      zIndex: 100,
      elevation: 24,
      alignItems: 'center',
    },
    toast: {
      width: '100%',
      maxWidth: DIALOG_MAX_WIDTH,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      backgroundColor: colors.raised,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      paddingHorizontal: space[4],
      paddingVertical: space[3],
    },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.yan.blue },
    text: { flex: 1 },
  }),
);
