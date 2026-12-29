import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue, StyleSheet } from 'react-native';
import { useReduceMotion } from '../../lib/a11y/use-reduce-motion.ts';
import { radius } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { motion } from '../../theme/tokens.generated.ts';

// A loading placeholder: a calm pulse that stands still when the person asked for Reduce Motion.
export function Skeleton({
  width = '100%',
  height = 16,
  rounded = radius.control,
}: {
  width?: DimensionValue;
  height?: number;
  rounded?: number;
}) {
  const styles = useStyles();
  const reduce = useReduceMotion();
  const opacity = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    if (reduce) {
      opacity.setValue(0.6);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: motion.maxMs * 4, useNativeDriver: true }),
        Animated.timing(opacity, {
          toValue: 0.6,
          duration: motion.maxMs * 4,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, opacity]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.base, { width, height, borderRadius: rounded, opacity }]}
    />
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({ base: { backgroundColor: colors.skeleton } }),
);
