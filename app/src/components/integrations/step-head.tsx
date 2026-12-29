import { StyleSheet, View } from 'react-native';
import {
  type SetupPlatform,
  type SetupStep,
  stepLabel,
  stepNumber,
  stepsOf,
} from '../../lib/integrations/setup.ts';
import { space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

/** The mockup's head of a setup step: one bar per step, filled up to this one, and "Step {n} of {total}". */
export function StepHead({ platform, step }: { platform: SetupPlatform; step: SetupStep }) {
  const styles = useStyles();
  const n = stepNumber(platform, step);
  const steps = stepsOf(platform);
  return (
    <View style={styles.box}>
      <View aria-hidden style={styles.bars}>
        {steps.map((s, i) => (
          <View key={s} style={[styles.bar, i < n && styles.on]} />
        ))}
      </View>
      <Text tone="muted">{stepLabel(platform, step)}</Text>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { gap: space[2] },
    bars: { flexDirection: 'row', gap: 6 },
    bar: { flex: 1, height: 4, borderRadius: 4, backgroundColor: colors.lineStrong },
    on: { backgroundColor: colors.accent },
  }),
);
