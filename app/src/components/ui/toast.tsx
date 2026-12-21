import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DIALOG_MAX_WIDTH } from '../../lib/layout/size-class.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Icon } from './icon.tsx';
import { Text } from './text.tsx';

// The confirmation after every change (M0d): a check, a Blue dot and one sentence, read aloud to screen readers.
// Success is never colour alone (brand: check icon + Blue dot + text). Shown over the screen for three seconds.
const Ctx = createContext<(text: string) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const show = useCallback((message: string) => {
    if (timer.current) clearTimeout(timer.current);
    setText(message);
    timer.current = setTimeout(() => setText(null), 3000);
  }, []);
  const value = useMemo(() => show, [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {text ? (
        <View
          pointerEvents="none"
          style={[
            styles.host,
            { top: insets.top + space[2], paddingStart: insets.left, paddingEnd: insets.right },
          ]}
        >
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.toast}>
            <Icon name="check" size={20} />
            <View style={styles.dot} />
            <Text style={styles.text}>{text}</Text>
          </View>
        </View>
      ) : null}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const styles = StyleSheet.create({
  // M9: centred and no wider than a dialog, so on a tablet it is a toast, not a banner across the screen.
  host: { position: 'absolute', start: space[4], end: space[4], zIndex: 100, alignItems: 'center' },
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
});
