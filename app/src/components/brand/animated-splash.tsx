import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, I18nManager, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { gradients, logoRules } from '../../theme/tokens.generated.ts';
import { Text } from '../ui/text.tsx';
import {
  canExit,
  exitMs,
  holdMs,
  SPLASH_LOGO_WIDTH,
  splashMotion,
  startValues,
  sweep,
} from './splash-plan.ts';
import { YanLogo } from './yan-logo.tsx';

// The splash after the native one (M12): the same lockup in the same place, which settles, then a Spectrum hairline
// draws in; when the app is ready it fades out. All movement runs on the native thread, so a busy JS thread (the session
// check) cannot stall it. It is decoration only: hidden from screen readers, no text, no sound, no haptics. It blocks
// touches while visible (about 1.8 s on a fast start) and is mounted once per cold start by the root Gate.
export function AnimatedSplash({
  ready,
  onShown,
  onDone,
}: {
  /** Fonts are loaded and the stored session has been checked. */
  ready: boolean;
  /** The first frame is on screen: the native splash can go. */
  onShown: () => void;
  onDone: () => void;
}) {
  const styles = useStyles();
  const [reduce, setReduce] = useState<boolean | null>(null); // null until the system has answered
  const [entranceDone, setEntranceDone] = useState(false);
  const [held, setHeld] = useState(false);
  const rise = useRef(new Animated.Value(0)).current;
  const line = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const run = useRef(new Animated.Value(0)).current; // the bright stretch of the hairline, 0 = before its start, 1 = past its end
  const finished = useRef(false);
  const lockupHeight = SPLASH_LOGO_WIDTH / logoRules.lockupRatio;
  const insets = useSafeAreaInsets();

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => alive && setReduce(on))
      .catch(() => alive && setReduce(false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  // Step 2 and 3: play the entrance once the system has said whether motion is wanted.
  useEffect(() => {
    if (reduce === null) return;
    if (reduce) {
      const at = startValues(true);
      rise.setValue(at.rise);
      line.setValue(at.line);
      setEntranceDone(true);
      return;
    }
    const settle = Animated.timing(rise, {
      toValue: 1,
      duration: splashMotion.riseMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const draw = Animated.timing(line, {
      toValue: 1,
      delay: splashMotion.lineDelayMs,
      duration: splashMotion.lineMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const run = Animated.parallel([settle, draw]);
    run.start(({ finished: ok }) => {
      if (ok) setEntranceDone(true);
    });
    return () => run.stop();
  }, [reduce, rise, line]);

  // Once the hairline is drawn, a bright stretch keeps sweeping along it until the splash leaves. Not with Reduce Motion.
  useEffect(() => {
    if (!entranceDone || reduce !== false) return;
    run.setValue(0);
    const loop = Animated.loop(
      Animated.timing(run, {
        toValue: 1,
        duration: sweep.ms,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [entranceDone, reduce, run]);

  // Hold the finished lockup for a moment so the splash is seen, not just flashed.
  useEffect(() => {
    if (!entranceDone) return;
    const id = setTimeout(() => setHeld(true), holdMs);
    return () => clearTimeout(id);
  }, [entranceDone]);

  // Step 5: leave when the app is ready and the entrance and hold have finished. Once.
  useEffect(() => {
    if (!canExit({ ready, entranceDone, held }) || finished.current) return;
    finished.current = true;
    Animated.timing(fade, {
      toValue: 0,
      duration: exitMs(reduce === true),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onDone());
  }, [ready, entranceDone, held, reduce, fade, onDone]);

  const lockupStyle = useMemo(
    () => ({
      transform: [
        {
          translateY: rise.interpolate({
            inputRange: [0, 1],
            outputRange: [splashMotion.riseFromY, 0],
          }),
        },
        {
          scale: rise.interpolate({
            inputRange: [0, 1],
            outputRange: [splashMotion.riseFromScale, 1],
          }),
        },
      ],
    }),
    [rise],
  );

  // The hairline grows from its start edge in both reading directions: a centred scaleX plus the matching shift.
  const half = splashMotion.lineWidth / 2;
  const lineStyle = useMemo(
    () => ({
      transform: [
        {
          translateX: line.interpolate({
            inputRange: [0, 1],
            outputRange: [I18nManager.isRTL ? half : -half, 0],
          }),
        },
        { scaleX: line },
      ],
    }),
    [line, half],
  );

  // The bright stretch enters before the hairline's start and leaves past its end (mirrored for right-to-left).
  const sweepStyle = useMemo(() => {
    const sign = I18nManager.isRTL ? -1 : 1;
    return {
      transform: [
        {
          translateX: run.interpolate({
            inputRange: [0, 1],
            outputRange: [-sweep.width * sign, splashMotion.lineWidth * sign],
          }),
        },
      ],
    };
  }, [run]);

  return (
    <Animated.View
      onLayout={onShown}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.root, { opacity: fade }]}
    >
      <View style={{ width: SPLASH_LOGO_WIDTH, height: lockupHeight }}>
        <Animated.View style={lockupStyle}>
          <YanLogo width={SPLASH_LOGO_WIDTH} label="" />
        </Animated.View>
        <Animated.View
          style={[
            styles.line,
            {
              top: lockupHeight + splashMotion.lineGap,
              start: (SPLASH_LOGO_WIDTH - splashMotion.lineWidth) / 2,
            },
            lineStyle,
          ]}
        >
          <View style={styles.track}>
            <View style={{ opacity: reduce ? 1 : 0.3 }}>
              <Hairline id="splash-base" width={splashMotion.lineWidth} />
            </View>
            <Animated.View style={[styles.sweep, sweepStyle]}>
              <Hairline id="splash-sweep" width={sweep.width} />
            </Animated.View>
          </View>
        </Animated.View>
      </View>
      <Animated.View
        style={[styles.footer, { paddingBottom: insets.bottom + space[6], opacity: rise }]}
      >
        <Text variant="label" tone="muted">
          {t('common.poweredBy')}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

// Spectrum runs cool to warm and is never reversed (the same three stops as the primary button).
function Hairline({ id, width }: { id: string; width: number }) {
  const [from, via, to] = gradients.spectrum.stops;
  const w = width;
  const h = splashMotion.lineHeight;
  return (
    <Svg width={w} height={h}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2={w} y2="0" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={from} />
          <Stop offset="0.5" stopColor={via} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={w} height={h} rx={h / 2} fill={`url(#${id})`} />
    </Svg>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.page,
      alignItems: 'center',
      justifyContent: 'center',
    },
    line: { position: 'absolute', width: splashMotion.lineWidth, height: splashMotion.lineHeight },
    track: { width: splashMotion.lineWidth, height: splashMotion.lineHeight, overflow: 'hidden' },
    sweep: {
      position: 'absolute',
      top: 0,
      start: 0,
      width: sweep.width,
      height: splashMotion.lineHeight,
    },
    footer: { position: 'absolute', bottom: 0, start: 0, end: 0, alignItems: 'center' },
  }),
);
